import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Headphones,
  Loader2,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadLastNotebookExport, markNotebookExportedNow } from '../../utils/aiChatStorage';
import {
  answerQuestionFromSources,
  AudioDialogueTurn,
  buildAudioOverviewScript,
  buildFaq,
  buildFlashcards,
  buildGlossary,
  buildStudyGuide,
  countWords,
  generateSuggestedQuestions,
  GroundedAnswer,
  loadLocalCustomNotes,
  LocalCustomNote,
  NotebookCitation,
  NotebookSourceItem,
  saveLocalCustomNotes,
} from '../../utils/notebookEngine';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { cleanTextForSpeech, loadVoicePrefs, pickBestVoice } from '../../utils/voiceChat';
import { buildUnifiedContextMarkdown, downloadTextFile, useServerCapabilities } from './shared';

type NotebookViewMode = 'studio' | 'sync';
type StudioDockTab = 'guide' | 'glossary' | 'cards' | 'audio';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: NotebookCitation[];
}

interface ParsedNotebookResult {
  takeaways: string[];
  flashcards: Array<{
    subject?: string;
    chapter?: string;
    level?: string;
    question: string;
    answer: string;
    formulaCue?: string;
  }>;
  tasks: Array<{
    title: string;
    subject: string;
    status?: 'Needs Practice' | 'Priority Pending' | 'Backlog';
  }>;
}

const NOTEBOOKLM_PROMPTS = [
  {
    title: 'Audio Overview (Podcast)',
    text: 'Create a calm, two-host podcast discussion summarizing the key ideas from my sources. Spend extra time on my Error Log mistakes and Priority Pending topics, using everyday analogies.',
  },
  {
    title: 'Active Recall Study Guide',
    text: 'Build a structured study guide organized by topic: (1) core definitions and formulas, (2) common exam traps from my mistake log, and (3) 10 short-answer self-test questions with answers at the end.',
  },
  {
    title: 'Weak-Spot Action Plan',
    text: 'Look across my YouTube lecture notes and pending roadmap items. Recommend the 3 highest-impact topics to finish first this week and explain what each session should produce.',
  },
];

function formatExportDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function NotebookLMTab({
  onOpenOpenJarvis,
}: {
  onOpenOpenJarvis?: () => void;
}) {
  const { state, selectedDate, activeLog, showToast, addGrillCard, addChapter } = useStudy();
  const serverCaps = useServerCapabilities();
  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];

  const [viewMode, setViewMode] = useState<NotebookViewMode>('studio');
  const [dockTab, setDockTab] = useState<StudioDockTab>('guide');

  // Durable custom notebook sources (zero backend required)
  const [customNotes, setCustomNotes] = useState<LocalCustomNote[]>(() => loadLocalCustomNotes());
  const [addingNote, setAddingNote] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteSubject, setNewNoteSubject] = useState(subjects[0]);
  const [newNoteBody, setNewNoteBody] = useState('');
  const customFileRef = useRef<HTMLInputElement | null>(null);

  // Checked sources inside Local Studio
  const [uncheckedIds, setUncheckedIds] = useState<Record<string, boolean>>({});
  const [studioQuery, setStudioQuery] = useState('');
  const [studioMessages, setStudioMessages] = useState<ChatTurn[]>([]);
  const [highlightedCitation, setHighlightedCitation] = useState<NotebookCitation | null>(null);
  const [studioCardsSent, setStudioCardsSent] = useState(false);

  // Audio Overview (Web Speech API 2-host dialogue)
  const [speechRate, setSpeechRate] = useState<number>(1.05);
  const [audioStatus, setAudioStatus] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [activeTurnIdx, setActiveTurnIdx] = useState<number>(-1);
  const stopFlagRef = useRef(false);

  // Google NotebookLM Sync state
  const nbFileInputRef = useRef<HTMLInputElement | null>(null);
  const [nbSubjectFilter, setNbSubjectFilter] = useState<string>('all');
  const [includeSyllabus, setIncludeSyllabus] = useState(true);
  const [includeErrors, setIncludeErrors] = useState(true);
  const [includeYouTube, setIncludeYouTube] = useState(true);
  const [includeSessions, setIncludeSessions] = useState(true);
  const [lastExportIso, setLastExportIso] = useState<string | null>(() => loadLastNotebookExport());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [nbPasteText, setNbPasteText] = useState('');
  const [nbSubject, setNbSubject] = useState(subjects[0]);
  const [nbChapter, setNbChapter] = useState('NotebookLM Import');
  const [nbParsing, setNbParsing] = useState(false);
  const [nbError, setNbError] = useState<string | null>(null);
  const [nbResult, setNbResult] = useState<ParsedNotebookResult | null>(null);
  const [nbCardsImported, setNbCardsImported] = useState(false);
  const [nbTasksImported, setNbTasksImported] = useState(false);

  useEffect(() => {
    saveLocalCustomNotes(customNotes);
  }, [customNotes]);

  useEffect(() => {
    return () => {
      stopFlagRef.current = true;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Build unified source catalog for In-App Local Studio
  const allSources = useMemo<NotebookSourceItem[]>(() => {
    const items: NotebookSourceItem[] = [];

    for (const vid of youtubeSources) {
      const content = [
        vid.summary,
        vid.keyConcepts.length ? `Key Concepts: ${vid.keyConcepts.join('. ')}` : '',
        vid.notebookNotes,
        vid.userNotes,
      ]
        .filter(Boolean)
        .join('\n\n');
      items.push({
        id: `yt:${vid.id}`,
        title: vid.title,
        kind: 'youtube',
        content: content || `YouTube video by ${vid.author} on ${vid.subject} (${vid.chapter}).`,
        meta: `${vid.subject} · YouTube`,
      });
    }

    for (const note of customNotes) {
      items.push({
        id: `note:${note.id}`,
        title: note.title,
        kind: 'note',
        content: note.content,
        meta: `${note.subject} · Custom Note`,
      });
    }

    const pendingChapters = state.chapters.filter((c) => c.status !== 'Done');
    if (pendingChapters.length > 0) {
      items.push({
        id: 'ws:roadmap',
        title: `${ws.navLabels.syllabus} (${pendingChapters.length} pending)`,
        kind: 'workspace',
        content: pendingChapters
          .map(
            (c) =>
              `${c.subject} — ${c.title}: status is ${ws.statusLabels[c.status] || c.status}.${
                c.notes ? ` Notes: ${c.notes}` : ''
              }`
          )
          .join('\n'),
        meta: 'Workspace',
      });
    }

    if (state.errorLog.length > 0) {
      items.push({
        id: 'ws:errors',
        title: `${ws.errorLogTitle} (${state.errorLog.length})`,
        kind: 'workspace',
        content: state.errorLog
          .map(
            (e) =>
              `${e.subject} ${e.chapter} (${e.mistakeType}, ${e.status}): ${e.summary}. Takeaway: ${e.takeaway}.`
          )
          .join('\n'),
        meta: 'Workspace',
      });
    }

    if (activeLog.pwLectures.length > 0) {
      items.push({
        id: 'ws:sessions',
        title: `Today's ${ws.sessionPlural} (${selectedDate})`,
        kind: 'workspace',
        content: activeLog.pwLectures
          .map(
            (s) =>
              `${s.subject} ${s.chapter}: ${s.topic} (${s.durationMin} minutes). ${ws.pairCheck1Label}: ${
                s.notesRevised ? 'Done' : 'Pending'
              }. ${ws.pairCheck2Label}: ${s.dppSolved ? 'Done' : 'Pending'}.`
          )
          .join('\n'),
        meta: 'Today',
      });
    }

    return items;
  }, [youtubeSources, customNotes, state.chapters, state.errorLog, activeLog.pwLectures, selectedDate, ws]);

  const activeSources = useMemo(
    () => allSources.filter((s) => !uncheckedIds[s.id]),
    [allSources, uncheckedIds]
  );

  const totalWords = useMemo(
    () => activeSources.reduce((acc, s) => acc + countWords(s.content), 0),
    [activeSources]
  );

  const suggestedQuestions = useMemo(
    () => generateSuggestedQuestions(activeSources),
    [activeSources]
  );
  const studyGuide = useMemo(
    () => buildStudyGuide(`${ws.appName} Notebook`, activeSources),
    [ws.appName, activeSources]
  );
  const glossary = useMemo(() => buildGlossary(activeSources), [activeSources]);
  const faqs = useMemo(() => buildFaq(activeSources), [activeSources]);
  const flashcards = useMemo(() => buildFlashcards(activeSources), [activeSources]);
  const audioScript = useMemo<AudioDialogueTurn[]>(
    () => buildAudioOverviewScript(`${ws.appName} Study Brief`, activeSources),
    [ws.appName, activeSources]
  );

  useEffect(() => {
    setStudioCardsSent(false);
  }, [activeSources.length]);

  const toggleSource = (id: string) => {
    setUncheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAddCustomNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim() || !newNoteBody.trim()) return;
    const item: LocalCustomNote = {
      id: `n-${Date.now().toString(36)}`,
      title: newNoteTitle.trim(),
      subject: newNoteSubject,
      content: newNoteBody.trim().slice(0, 24000),
      createdAt: new Date().toISOString(),
    };
    setCustomNotes((prev) => [item, ...prev]);
    setNewNoteTitle('');
    setNewNoteBody('');
    setAddingNote(false);
    showToast(`Added source "${item.title}".`, 'success');
  };

  const handleUploadCustomSource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = (await file.text()).slice(0, 24000);
      const item: LocalCustomNote = {
        id: `n-${Date.now().toString(36)}`,
        title: file.name.replace(/\.(md|txt)$/i, ''),
        subject: subjects[0],
        content,
        createdAt: new Date().toISOString(),
      };
      setCustomNotes((prev) => [item, ...prev]);
      showToast(`Imported "${file.name}" into Local Studio.`, 'success');
    } catch {
      showToast('Could not read file. Use a .txt or .md file.', 'warning');
    } finally {
      e.target.value = '';
    }
  };

  const handleStudioAsk = (overrideQ?: string) => {
    const q = (overrideQ ?? studioQuery).trim();
    if (!q) return;
    const ans: GroundedAnswer = answerQuestionFromSources(q, activeSources);
    setStudioMessages((prev) => [
      ...prev,
      { id: `sq-${Date.now()}`, role: 'user', text: q },
      {
        id: `sa-${Date.now() + 1}`,
        role: 'assistant',
        text: ans.text,
        citations: ans.citations,
      },
    ]);
    if (ans.citations[0]) setHighlightedCitation(ans.citations[0]);
    if (!overrideQ) setStudioQuery('');
  };

  // Web Speech API 2-host podcast player
  const stopAudio = () => {
    stopFlagRef.current = true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setAudioStatus('idle');
    setActiveTurnIdx(-1);
  };

  const playAudioFrom = (startIndex: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      showToast('Browser speech synthesis is not available here. You can still read or download the script.', 'warning');
      return;
    }
    if (audioScript.length === 0) return;

    window.speechSynthesis.cancel();
    stopFlagRef.current = false;
    setAudioStatus('playing');

    const prefs = loadVoicePrefs();
    const voices = window.speechSynthesis.getVoices();
    const alexVoice = pickBestVoice(voices, prefs.lang, prefs.voiceURI);
    const otherCandidates = voices.filter(
      (v) =>
        v.voiceURI !== alexVoice?.voiceURI &&
        v.lang.toLowerCase().startsWith(prefs.lang.split('-')[0])
    );
    const samVoice = otherCandidates[0] || voices.find((v) => v.voiceURI !== alexVoice?.voiceURI) || alexVoice;

    const speakTurn = (idx: number) => {
      if (stopFlagRef.current || idx >= audioScript.length) {
        setAudioStatus('idle');
        setActiveTurnIdx(-1);
        return;
      }
      setActiveTurnIdx(idx);
      const turn = audioScript[idx];
      const utt = new SpeechSynthesisUtterance(cleanTextForSpeech(turn.text, 600));
      utt.rate = speechRate;
      utt.pitch = turn.speaker === 'Alex' ? 1.02 : 0.94;
      const chosen = turn.speaker === 'Alex' ? alexVoice : samVoice;
      if (chosen) utt.voice = chosen;
      utt.onend = () => {
        if (!stopFlagRef.current) speakTurn(idx + 1);
      };
      utt.onerror = () => {
        setAudioStatus('idle');
        setActiveTurnIdx(-1);
      };
      window.speechSynthesis.speak(utt);
    };

    speakTurn(startIndex);
  };

  const handleTogglePause = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (audioStatus === 'playing') {
      window.speechSynthesis.pause();
      setAudioStatus('paused');
    } else if (audioStatus === 'paused') {
      window.speechSynthesis.resume();
      setAudioStatus('playing');
    }
  };

  // Google NotebookLM Sync logic
  const matchesSubject = (sub: string) =>
    nbSubjectFilter === 'all' || sub.toLowerCase() === nbSubjectFilter.toLowerCase();

  const filteredYouTube = useMemo(
    () => youtubeSources.filter((v) => matchesSubject(v.subject)),
    [youtubeSources, nbSubjectFilter]
  );

  const notebookYouTubeUrls = useMemo(
    () => filteredYouTube.map((v) => v.url).join('\n'),
    [filteredYouTube]
  );

  const packMarkdown = useMemo(
    () =>
      buildUnifiedContextMarkdown({
        appName: ws.appName,
        profileTag: ws.profileTag,
        selectedDate,
        scopeLabel: nbSubjectFilter === 'all' ? 'All Subjects' : nbSubjectFilter,
        chapters: state.chapters.filter((c) => matchesSubject(c.subject)),
        errorLog: state.errorLog.filter((e) => matchesSubject(e.subject)),
        errorLogTitle: ws.errorLogTitle,
        statusLabels: ws.statusLabels,
        youtubeSources: filteredYouTube,
        sessions: activeLog.pwLectures.filter((l) => matchesSubject(l.subject)),
        sessionPlural: ws.sessionPlural,
        pairCheck1Label: ws.pairCheck1Label,
        pairCheck2Label: ws.pairCheck2Label,
        localNotes: customNotes.filter((n) => matchesSubject(n.subject)),
        includeSyllabus,
        includeErrors,
        includeYouTube,
        includeSessions,
        includeLocalNotes: true,
        heading: 'Study Source Pack for NotebookLM & OpenJarvis',
      }),
    [
      activeLog.pwLectures,
      customNotes,
      filteredYouTube,
      includeErrors,
      includeSessions,
      includeSyllabus,
      includeYouTube,
      nbSubjectFilter,
      selectedDate,
      state.chapters,
      state.errorLog,
      ws,
    ]
  );

  const packWordCount = useMemo(
    () => packMarkdown.split(/\s+/).filter(Boolean).length,
    [packMarkdown]
  );
  const packReadMin = Math.max(1, Math.round(packWordCount / 220));
  const lastExportLabel = formatExportDate(lastExportIso);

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

  const handleExportPack = (kind: 'copy' | 'md' | 'txt') => {
    const slug = nbSubjectFilter === 'all' ? 'all' : nbSubjectFilter.toLowerCase().replace(/\s+/g, '-');
    if (kind === 'copy') void copyText('nb-pack', packMarkdown, 'Source Pack copied.');
    else if (kind === 'md') {
      downloadTextFile(`notebooklm-${slug}-${selectedDate}.md`, packMarkdown, 'text/markdown');
      showToast('Downloaded Markdown source pack.', 'success');
    } else {
      downloadTextFile(`notebooklm-${slug}-${selectedDate}.txt`, packMarkdown, 'text/plain');
      showToast('Downloaded text source pack.', 'success');
    }
    setLastExportIso(markNotebookExportedNow());
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setNbPasteText((await file.text()).slice(0, 24000));
      setNbError(null);
      showToast(`Loaded "${file.name}".`, 'success');
    } catch {
      setNbError('Could not read file. Use a .txt or .md file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleLocalExtract = () => {
    const text = nbPasteText.trim();
    if (text.length < 20) return;
    setNbError(null);
    setNbCardsImported(false);
    setNbTasksImported(false);
    const src: NotebookSourceItem = {
      id: 'paste-local',
      title: nbChapter.trim() || 'Pasted Notes',
      kind: 'note',
      content: text,
      meta: nbSubject,
    };
    const guide = buildStudyGuide(src.title, [src]);
    const localCards = buildFlashcards([src]);
    setNbResult({
      takeaways: guide.takeaways.slice(0, 4).map((t) => t.text),
      flashcards: localCards.map((c) => ({
        subject: nbSubject,
        chapter: nbChapter.trim() || 'NotebookLM Import',
        level: ws.grillLevels[0] || 'Core',
        question: c.question,
        answer: c.answer,
      })),
      tasks: guide.keyTerms.slice(0, 3).map((k) => ({
        title: `Revise "${k.term}" notes & problems`,
        subject: nbSubject,
        status: 'Needs Practice',
      })),
    });
    showToast('Extracted locally — zero API key used!', 'success');
  };

  const handleParse = async () => {
    setNbError(null);
    setNbCardsImported(false);
    setNbTasksImported(false);
    setNbParsing(true);
    try {
      const resp = await fetch('/api/notebooklm/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: nbPasteText,
          defaultSubject: nbSubject,
          defaultChapter: nbChapter.trim() || 'NotebookLM Import',
        }),
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data) {
        throw new Error(data?.error || 'fallback');
      }
      setNbResult({
        takeaways: Array.isArray(data.takeaways) ? data.takeaways : [],
        flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
      });
      showToast('NotebookLM content organized for review.', 'success');
    } catch {
      handleLocalExtract();
    } finally {
      setNbParsing(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* Studio Mode Switcher */}
      <div className="pr-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('studio')}
            className={`pr-btn-radius inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              viewMode === 'studio'
                ? 'border-primary bg-primary text-primary-ink'
                : 'border-line bg-canvas text-ink-secondary hover:text-ink'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>In-App Notebook Studio</span>
            <span className="rounded-full bg-surface/20 px-1.5 py-0.5 text-[9px] uppercase tracking-wide">
              Free
            </span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('sync')}
            className={`pr-btn-radius inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              viewMode === 'sync'
                ? 'border-primary bg-primary text-primary-ink'
                : 'border-line bg-canvas text-ink-secondary hover:text-ink'
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Sync &amp; Import</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-ink-muted">
          <span className="tabular-nums">
            <strong className="text-ink">{activeSources.length}</strong>/{allSources.length} sources ·{' '}
            <strong className="text-ink">{totalWords}</strong> words
          </span>
          {onOpenOpenJarvis && (
            <button
              type="button"
              onClick={onOpenOpenJarvis}
              className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-primary hover:border-primary cursor-pointer"
            >
              <Cpu className="h-3 w-3" /> Local AI
            </button>
          )}
        </div>
      </div>

      {viewMode === 'studio' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Pane 1: Sources Rail */}
          <aside className="pr-panel p-4 space-y-3 lg:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                Sources ({allSources.length})
              </h2>
              <div className="flex items-center gap-1">
                <input
                  ref={customFileRef}
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  className="hidden"
                  onChange={(e) => void handleUploadCustomSource(e)}
                />
                <button
                  type="button"
                  onClick={() => customFileRef.current?.click()}
                  title="Upload .txt or .md source"
                  className="pr-btn-radius inline-flex h-7 w-7 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAddingNote((v) => !v)}
                  title="Add custom note source"
                  className="pr-btn-radius inline-flex h-7 items-center gap-1 border border-primary bg-primary-soft px-2 text-[11px] font-semibold text-primary cursor-pointer"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
            </div>

            {addingNote && (
              <form onSubmit={handleAddCustomNote} className="pr-card bg-canvas p-3 space-y-2">
                <input
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  placeholder="Source title (e.g. Chapter 4 Summary)"
                  className="pr-control w-full px-2.5 py-1.5 text-xs"
                />
                <select
                  value={newNoteSubject}
                  onChange={(e) => setNewNoteSubject(e.target.value)}
                  className="pr-control w-full px-2.5 py-1.5 text-xs"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={4}
                  value={newNoteBody}
                  onChange={(e) => setNewNoteBody(e.target.value)}
                  placeholder="Paste lecture transcript, book excerpt, formulas, or PDF text…"
                  className="pr-control w-full px-2.5 py-1.5 text-xs"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAddingNote(false)}
                    className="pr-btn-radius border border-line px-2.5 py-1 text-[11px] text-ink-secondary cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="pr-btn-radius border border-primary bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-ink cursor-pointer"
                  >
                    Save Source
                  </button>
                </div>
              </form>
            )}

            {allSources.length === 0 ? (
              <p className="pr-card bg-canvas p-3 text-xs leading-relaxed text-ink-secondary">
                No sources yet. Add a custom note above, upload a <code className="font-mono">.md/.txt</code> file, or save videos in the <strong className="text-ink">YouTube</strong> tab.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[500px] overflow-y-auto pr-0.5 pr-scroll-subtle">
                {allSources.map((src, idx) => {
                  const checked = !uncheckedIds[src.id];
                  const isCustom = src.id.startsWith('note:');
                  return (
                    <div
                      key={src.id}
                      className={`pr-card p-2.5 transition-colors ${
                        checked ? 'border-primary/45 bg-primary-soft/30' : 'bg-canvas opacity-70'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSource(src.id)}
                          aria-label={`Include source ${src.title}`}
                          className="mt-0.5 accent-[var(--accent-primary)]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-ink">
                            <span className="mr-1 font-mono text-[10px] text-primary">[{idx + 1}]</span>
                            {src.title}
                          </p>
                          <p className="mt-0.5 text-[10px] text-ink-muted">
                            {src.meta} · {countWords(src.content)}w
                          </p>
                        </div>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => {
                              const noteId = src.id.slice(5);
                              setCustomNotes((prev) => prev.filter((n) => n.id !== noteId));
                            }}
                            aria-label={`Delete ${src.title}`}
                            className="text-ink-muted hover:text-alert cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Local Grounded Engine · 100% offline &amp; free. Citations map directly to checked source numbers.
            </p>
          </aside>

          {/* Pane 2: Grounded Q&A Chat */}
          <div className="pr-panel flex min-h-[540px] flex-col p-4 lg:col-span-5">
            <div className="flex items-start justify-between gap-2 border-b border-line pb-2.5">
              <div>
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  Ask Your Sources
                </h2>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Answers strictly from your {activeSources.length} checked source{activeSources.length === 1 ? '' : 's'} with clickable citations.
                </p>
              </div>
              {studioMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStudioMessages([]);
                    setHighlightedCitation(null);
                  }}
                  className="text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1 max-h-[390px] pr-scroll-subtle">
              {studioMessages.length === 0 ? (
                <div className="space-y-3 pt-2">
                  <p className="text-xs text-ink-muted">Try asking one of these from your checked sources:</p>
                  <div className="space-y-1.5">
                    {suggestedQuestions.map((sq) => (
                      <button
                        key={sq}
                        type="button"
                        onClick={() => handleStudioAsk(sq)}
                        className="pr-card block w-full bg-canvas px-3 py-2 text-left text-xs text-ink hover:border-primary cursor-pointer"
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                studioMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`pr-card max-w-[94%] px-3.5 py-2.5 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'border-primary/40 bg-primary-soft text-ink'
                          : 'bg-canvas text-ink'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      {m.citations && m.citations.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1 border-t border-line pt-2">
                          {m.citations.map((c, ci) => (
                            <button
                              key={`${c.sourceId}-${ci}`}
                              type="button"
                              onClick={() => setHighlightedCitation(c)}
                              className="pr-pill border border-primary/40 bg-primary-soft/50 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                            >
                              [{c.index}] {c.sourceTitle.slice(0, 18)}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {highlightedCitation && (
              <div className="mb-2 pr-card border-primary/40 bg-primary-soft/25 p-2.5 text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-primary">
                    Citation [{highlightedCitation.index}] · {highlightedCitation.sourceTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHighlightedCitation(null)}
                    className="text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Hide
                  </button>
                </div>
                <p className="text-ink-secondary">{highlightedCitation.excerpt}</p>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleStudioAsk();
              }}
              className="mt-auto flex items-center gap-2 border-t border-line pt-3"
            >
              <input
                value={studioQuery}
                onChange={(e) => setStudioQuery(e.target.value)}
                placeholder="Ask a question across your checked sources…"
                className="pr-control flex-1 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={!studioQuery.trim()}
                className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary px-3 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {/* Pane 3: Studio Output Dock */}
          <aside className="pr-panel p-4 flex flex-col gap-3 lg:col-span-4 max-h-[600px]">
            <div className="flex items-center gap-1 overflow-x-auto border-b border-line pb-2.5">
              {(
                [
                  { id: 'guide', label: 'Guide' },
                  { id: 'glossary', label: 'Glossary' },
                  { id: 'cards', label: `Cards (${flashcards.length})` },
                  { id: 'audio', label: 'Audio' },
                ] as Array<{ id: StudioDockTab; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDockTab(t.id)}
                  className={`pr-pill shrink-0 border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    dockTab === t.id
                      ? 'border-primary bg-primary text-primary-ink'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {t.id === 'audio' && <Headphones className="mr-1 inline h-3 w-3" />}
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto pr-1 space-y-3 pr-scroll-subtle">
              {dockTab === 'guide' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-ink-muted">Auto-generated offline</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText('guide-md', studyGuide.markdown, 'Study guide copied.')
                        }
                        className="text-[11px] font-medium text-primary cursor-pointer"
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(`study-guide-${selectedDate}.md`, studyGuide.markdown)
                        }
                        className="text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        .md
                      </button>
                    </div>
                  </div>
                  <div className="pr-card bg-canvas p-3">
                    <SimpleMarkdown content={studyGuide.markdown} className="text-xs" />
                  </div>
                </>
              )}

              {dockTab === 'glossary' && (
                <div className="space-y-2">
                  {glossary.length === 0 ? (
                    <p className="text-xs text-ink-muted">Check sources with text to extract key terms.</p>
                  ) : (
                    glossary.map((g) => (
                      <div key={g.term} className="pr-card bg-canvas p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-ink capitalize">{g.term}</span>
                          <span className="font-mono text-[10px] text-primary">{g.count}×</span>
                        </div>
                        <p className="text-ink-secondary leading-relaxed">{g.context}</p>
                        <p className="text-[10px] text-ink-muted">Source: {g.sourceTitle}</p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {dockTab === 'cards' && (
                <div className="space-y-2.5">
                  {flashcards.length > 0 && (
                    <button
                      type="button"
                      disabled={studioCardsSent}
                      onClick={() => {
                        flashcards.forEach((fc) =>
                          addGrillCard({
                            subject: subjects[0],
                            chapter: fc.sourceTitle.slice(0, 40),
                            level: ws.grillLevels[0] || 'Core',
                            question: fc.question,
                            answer: fc.answer,
                          })
                        );
                        setStudioCardsSent(true);
                        showToast(`Sent ${flashcards.length} cards to ${ws.navLabels.grill}.`, 'success');
                      }}
                      className="pr-btn-radius w-full inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-3 py-2 text-xs font-semibold text-primary-ink disabled:opacity-60 cursor-pointer"
                    >
                      {studioCardsSent ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Sent to {ws.navLabels.grill}
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" /> Send All ({flashcards.length}) to {ws.navLabels.grill}
                        </>
                      )}
                    </button>
                  )}
                  {faqs.map((faq, i) => (
                    <div key={i} className="pr-card bg-canvas p-2.5 text-xs space-y-1">
                      <p className="font-semibold text-ink">Q: {faq.question}</p>
                      <p className="text-ink-secondary">A: {faq.answer}</p>
                      <p className="text-[10px] text-ink-muted">
                        [{faq.citationIndex}] {faq.sourceTitle}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {dockTab === 'audio' && (
                <div className="space-y-3">
                  <div className="pr-card bg-canvas p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                        <Volume2 className="h-3.5 w-3.5 text-primary" />
                        2-Host Audio Overview
                      </p>
                      <select
                        value={speechRate}
                        onChange={(e) => setSpeechRate(Number(e.target.value))}
                        aria-label="Playback speed"
                        className="pr-control px-2 py-0.5 text-[11px] font-mono"
                      >
                        <option value={0.85}>0.85×</option>
                        <option value={1}>1.0×</option>
                        <option value={1.05}>1.05×</option>
                        <option value={1.2}>1.2×</option>
                        <option value={1.4}>1.4×</option>
                      </select>
                    </div>
                    <p className="text-[11px] text-ink-secondary">
                      Alex &amp; Sam read a grounded recap aloud using your browser&apos;s built-in Speech Synthesis — 100% free &amp; private.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {audioStatus === 'idle' ? (
                        <button
                          type="button"
                          disabled={audioScript.length === 0}
                          onClick={() => playAudioFrom(0)}
                          className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" /> Play Recap
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={handleTogglePause}
                            className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
                          >
                            {audioStatus === 'playing' ? (
                              <>
                                <Pause className="h-3.5 w-3.5" /> Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5 fill-current" /> Resume
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={stopAudio}
                            className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-xs text-ink cursor-pointer"
                          >
                            <Square className="h-3 w-3 fill-current" /> Stop
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const md = audioScript
                            .map((t) => `**${t.speaker}:** ${t.text}`)
                            .join('\n\n');
                          downloadTextFile(`audio-overview-${selectedDate}.md`, md);
                        }}
                        className="pr-btn-radius ml-auto inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-secondary cursor-pointer"
                      >
                        <Download className="h-3 w-3" /> Script
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {audioScript.map((turn, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => playAudioFrom(idx)}
                        className={`pr-card block w-full p-2.5 text-left text-xs leading-relaxed transition-colors cursor-pointer ${
                          activeTurnIdx === idx
                            ? 'border-primary bg-primary-soft/55 text-ink'
                            : 'bg-canvas text-ink-secondary hover:border-line-strong'
                        }`}
                      >
                        <span
                          className={`mr-1.5 font-mono text-[10px] font-bold uppercase ${
                            turn.speaker === 'Alex' ? 'text-primary' : 'text-recovery'
                          }`}
                        >
                          {turn.speaker}
                        </span>
                        {turn.text}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      ) : (
        /* Google NotebookLM & OpenJarvis Sync View */
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="pr-panel p-4 space-y-4 lg:col-span-7 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="pr-heading-sm text-sm font-bold text-ink">1. Build Unified Source Pack</h2>
                  <p className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="h-3 w-3" /> {packWordCount} words (~{packReadMin} min read)
                    </span>
                    {lastExportLabel && <span>· Exported {lastExportLabel}</span>}
                  </p>
                </div>
                <a
                  href="https://notebooklm.google.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink"
                >
                  <span>Open NotebookLM</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {['all', ...subjects].map((sub) => (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => setNbSubjectFilter(sub)}
                    className={`pr-pill border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      nbSubjectFilter === sub
                        ? 'border-primary bg-primary text-primary-ink'
                        : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {sub === 'all' ? 'All Subjects' : sub}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                {[
                  { label: 'Syllabus & Backlog', val: includeSyllabus, set: setIncludeSyllabus },
                  { label: ws.errorLogTitle, val: includeErrors, set: setIncludeErrors },
                  { label: `YouTube (${filteredYouTube.length})`, val: includeYouTube, set: setIncludeYouTube },
                  { label: 'Today Sessions', val: includeSessions, set: setIncludeSessions },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className={`pr-card flex items-center gap-2 px-3 py-2 cursor-pointer ${
                      opt.val ? 'border-primary bg-primary-soft/40 text-ink' : 'bg-canvas text-ink-secondary'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={opt.val}
                      onChange={(e) => opt.set(e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span className="truncate">{opt.label}</span>
                  </label>
                ))}
              </div>

              <pre className="pr-control max-h-72 overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed text-ink-secondary pr-scroll-subtle">
                {packMarkdown}
              </pre>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportPack('copy')}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copiedKey === 'nb-pack' ? 'Copied' : 'Copy Pack'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPack('md')}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Download .md
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPack('txt')}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Download .txt
                </button>
                {filteredYouTube.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        'nb-yt-urls',
                        notebookYouTubeUrls,
                        `Copied ${filteredYouTube.length} YouTube URL${filteredYouTube.length === 1 ? '' : 's'}.`
                      )
                    }
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                  >
                    <Youtube className="h-3.5 w-3.5" />
                    <span>
                      {copiedKey === 'nb-yt-urls'
                        ? 'URLs Copied'
                        : `Copy URLs (${filteredYouTube.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="pr-panel p-4 space-y-3 lg:col-span-5 sm:p-5">
              <h2 className="pr-heading-sm text-sm font-bold text-ink">Prompts for Google NotebookLM</h2>
              <p className="text-xs text-ink-secondary">
                Google NotebookLM has no public sync API yet, so paste any prompt below right after uploading your pack:
              </p>
              <div className="space-y-2.5">
                {NOTEBOOKLM_PROMPTS.map((tpl, i) => (
                  <div key={tpl.title} className="pr-card bg-canvas p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-ink">{tpl.title}</p>
                      <button
                        type="button"
                        onClick={() => void copyText(`tpl-${i}`, tpl.text, 'Prompt copied.')}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedKey === `tpl-${i}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-secondary">{tpl.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pr-panel p-4 space-y-3 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  2. Import Back from NotebookLM
                </h2>
                <p className="text-xs text-ink-secondary">
                  Paste notes or load a <code className="font-mono">.md</code> / <code className="font-mono">.txt</code> file. Extract locally for free, or use Gemini API when connected.
                </p>
              </div>
              <div>
                <input
                  ref={nbFileInputRef}
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e)}
                />
                <button
                  type="button"
                  onClick={() => nbFileInputRef.current?.click()}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" /> Load .md / .txt
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-ink-secondary">
                <span>Default Subject</span>
                <select
                  value={nbSubject}
                  onChange={(e) => setNbSubject(e.target.value)}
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
                <span>Default Chapter / Tag</span>
                <input
                  value={nbChapter}
                  onChange={(e) => setNbChapter(e.target.value)}
                  className="pr-control w-full px-3 py-2 text-xs"
                />
              </label>
            </div>

            <textarea
              rows={5}
              value={nbPasteText}
              onChange={(e) => setNbPasteText(e.target.value)}
              placeholder="Paste your NotebookLM study guide, quiz questions, or briefing doc here…"
              className="pr-control w-full px-3 py-2 text-sm"
            />

            {nbError && (
              <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
                {nbError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLocalExtract}
                disabled={nbPasteText.trim().length < 20}
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Extract Locally (Free)</span>
              </button>
              {serverCaps.geminiConfigured && (
                <button
                  type="button"
                  onClick={() => void handleParse()}
                  disabled={nbParsing || nbPasteText.trim().length < 20}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-4 py-2 text-xs font-medium text-ink hover:border-primary disabled:opacity-50 cursor-pointer"
                >
                  {nbParsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-primary" />}
                  <span>{nbParsing ? 'Extracting…' : 'Extract with Gemini'}</span>
                </button>
              )}
            </div>

            {nbResult && (
              <div className="pr-card bg-canvas p-4 space-y-4">
                {nbResult.takeaways.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-ink">Key Takeaways</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-ink-secondary">
                      {nbResult.takeaways.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {nbResult.flashcards.length > 0 && (
                  <div className="space-y-2 border-t border-line pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-ink">
                        Flashcards ({nbResult.flashcards.length})
                      </p>
                      <button
                        type="button"
                        disabled={nbCardsImported}
                        onClick={() => {
                          nbResult.flashcards.forEach((fc) =>
                            addGrillCard({
                              subject: fc.subject || nbSubject,
                              chapter: fc.chapter || nbChapter || 'NotebookLM Import',
                              level: fc.level || ws.grillLevels[0] || 'Core',
                              question: fc.question,
                              answer: fc.answer,
                              formulaCue: fc.formulaCue || undefined,
                            })
                          );
                          setNbCardsImported(true);
                          showToast(`Imported ${nbResult.flashcards.length} cards to ${ws.navLabels.grill}.`, 'success');
                        }}
                        className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                      >
                        {nbCardsImported ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> Imported to {ws.navLabels.grill}
                          </>
                        ) : (
                          <>
                            <Plus className="h-3 w-3" /> Import All to {ws.navLabels.grill}
                          </>
                        )}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {nbResult.flashcards.map((fc, i) => (
                        <div key={i} className="pr-control p-2.5 text-xs space-y-1">
                          <p className="font-medium text-ink">Q: {fc.question}</p>
                          <p className="text-ink-secondary">A: {fc.answer}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {nbResult.tasks.length > 0 && (
                  <div className="space-y-2 border-t border-line pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-ink">
                        Follow-up Tasks ({nbResult.tasks.length})
                      </p>
                      <button
                        type="button"
                        disabled={nbTasksImported}
                        onClick={() => {
                          nbResult.tasks.forEach((task) =>
                            addChapter({
                              title: task.title,
                              subject: task.subject || nbSubject,
                              classLevel: 12,
                              status: task.status || 'Needs Practice',
                              isBridge: false,
                              highRoi: true,
                            })
                          );
                          setNbTasksImported(true);
                          showToast(`Added ${nbResult.tasks.length} tasks to roadmap.`, 'success');
                        }}
                        className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                      >
                        {nbTasksImported ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> Added to {ws.navLabels.syllabus}
                          </>
                        ) : (
                          <>
                            <Plus className="h-3 w-3" /> Add All to {ws.navLabels.syllabus}
                          </>
                        )}
                      </button>
                    </div>
                    <ul className="space-y-1 text-xs text-ink-secondary">
                      {nbResult.tasks.map((task, i) => (
                        <li key={i}>
                          • <strong className="text-ink">{task.title}</strong> ({task.subject})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
