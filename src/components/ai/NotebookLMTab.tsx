import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Pin,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadLastNotebookExport, markNotebookExportedNow } from '../../utils/aiChatStorage';
import { loadOpenJarvisConfig, sendOpenJarvisChat } from '../../utils/openJarvis';
import {
  getWebEdgeSnapshot,
  streamWebEdgeChat,
  subscribeWebEdge,
} from '../../utils/webEdgeAI';
import {
  GEMINI_HELIUM_LABEL,
  getGeminiHeliumStatus,
  parseNotebookWithGeminiHelium,
  sendGeminiHeliumChat,
} from '../../utils/geminiHelium';
import { getPrivacyPrefs } from '../../utils/privacyCrypto';
import {
  isSpeechSynthesisSupported,
  speakLocalText,
  stopLocalSpeech,
} from '../../utils/localVoice';
import {
  answerQuestionFromSources,
  AudioDialogueTurn,
  buildAudioOverviewScript,
  buildFaq,
  buildFlashcards,
  buildGlossary,
  buildStudyGuide,
  countWords,
  createLocalNoteId,
  findDuplicateCustomNote,
  flashcardFingerprint,
  generateSuggestedQuestions,
  GroundedAnswer,
  loadLocalCustomNotes,
  LocalCustomNote,
  MAX_LOCAL_NOTE_CHARS,
  MAX_LOCAL_NOTES,
  MAX_NOTE_IMPORT_BYTES,
  NotebookCitation,
  NotebookSourceItem,
  saveLocalCustomNotes,
  taskFingerprint,
  truncateNoteContent,
} from '../../utils/notebookEngine';
import { SimpleMarkdown } from '../SimpleMarkdown';
import {
  buildUnifiedContextMarkdown,
  copyTextWithFallback,
  downloadTextFile,
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
} from './shared';

type NotebookViewMode = 'studio' | 'sync';
type CenterMode = 'ask' | 'editor';
type StudioDockTab = 'guide' | 'glossary' | 'cards' | 'audio';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  engineLabel?: string;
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
    text: 'Create a calm, two-host podcast discussion summarizing the key ideas from my sources. Spend extra time on my open mistakes and Priority Pending topics, using everyday analogies.',
  },
  {
    title: 'Active Recall Study Guide',
    text: 'Build a structured study guide organized by topic: (1) core definitions and formulas, (2) common exam traps from my mistake log, and (3) 10 short-answer self-test questions with answers at the end.',
  },
  {
    title: 'Weak-Spot Action Plan',
    text: 'Look across my video notes and pending roadmap items. Recommend the 3 highest-impact topics to finish first this week and explain what each session should produce.',
  },
];

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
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
  const ws = state.settings.workspace;
  const aiName = ws.navLabels.ai || 'AI';
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];

  const [viewMode, setViewMode] = useState<NotebookViewMode>('studio');
  const [centerMode, setCenterMode] = useState<CenterMode>('ask');
  const [dockTab, setDockTab] = useState<StudioDockTab>('guide');
  const [mobilePane, setMobilePane] = useState<'sources' | 'chat' | 'dock'>('chat');

  // Durable custom notebook sources
  const [customNotes, setCustomNotes] = useState<LocalCustomNote[]>(() => loadLocalCustomNotes());
  const [noteSaveWarning, setNoteSaveWarning] = useState<string | null>(null);
  // Only locally-mutated notes are written back. Saving on mount (or after an
  // external sync) used to silently truncate stored notes to the cap and
  // could overwrite another tab's newer copy with this tab's stale one.
  const notesDirtyRef = useRef(false);
  const customNotesRef = useRef(customNotes);
  useEffect(() => {
    customNotesRef.current = customNotes;
  });
  const markNotesDirty = () => {
    notesDirtyRef.current = true;
  };

  useEffect(() => {
    const syncNotes = () => {
      // Unsaved local edits win over another tab's copy until they persist.
      if (notesDirtyRef.current) return;
      setCustomNotes(loadLocalCustomNotes());
    };
    const cleared = () => {
      notesDirtyRef.current = false;
      setCustomNotes([]);
      setNoteSaveWarning(null);
    };
    window.addEventListener('pr-local-data-cleared', cleared);
    window.addEventListener('storage', syncNotes);
    return () => {
      window.removeEventListener('pr-local-data-cleared', cleared);
      window.removeEventListener('storage', syncNotes);
    };
  }, []);

  useEffect(() => {
    if (!notesDirtyRef.current) return;
    const result = saveLocalCustomNotes(customNotes);
    if (!result.ok) {
      setNoteSaveWarning(
        `Notes could not be saved on this device${result.error ? ` (${result.error})` : ''}. ` +
          'Keep this tab open and download important notes as .md until saving works again.'
      );
      return;
    }
    notesDirtyRef.current = false;
    setNoteSaveWarning(
      result.droppedCount > 0
        ? `${result.droppedCount} note${result.droppedCount === 1 ? '' : 's'} over the ${MAX_LOCAL_NOTES}-note limit could not be kept on this device. ` +
            'Pinned and most recently edited notes were kept — download or delete notes to make room.'
        : null
    );
  }, [customNotes]);

  // Source filters & active note/source reader-editor
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceSubjectFilter, setSourceSubjectFilter] = useState<string>('all');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [editorPreview, setEditorPreview] = useState(false);
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(null);
  const customFileRef = useRef<HTMLInputElement | null>(null);

  // Checked sources inside Local Studio. Defaults follow aiContextFlags
  // (notes/errors/youtube/roadmap start unchecked when their category is
  // off); checkedOverrides records only explicit user choices, which win
  // over the default and survive flag changes.
  const [aiContextFlags, setAiContextFlags] = useState(
    () => getPrivacyPrefs().aiContextFlags
  );
  const [checkedOverrides, setCheckedOverrides] = useState<Record<string, boolean>>({});
  const defaultCheckedForSource = (id: string): boolean => {
    if (id.startsWith('note:')) return aiContextFlags.notes;
    if (id.startsWith('yt:')) return aiContextFlags.youtube;
    if (id === 'ws:errors') return aiContextFlags.errors;
    if (id === 'ws:roadmap') return aiContextFlags.roadmap;
    return true;
  };
  const isSourceChecked = (id: string): boolean =>
    checkedOverrides[id] ?? defaultCheckedForSource(id);
  const [studioQuery, setStudioQuery] = useState('');
  const [studioBusy, setStudioBusy] = useState(false);
  const [studioMessages, setStudioMessages] = useState<ChatTurn[]>([]);
  const [highlightedCitation, setHighlightedCitation] = useState<NotebookCitation | null>(null);
  // Keyed by card content, not list index, so revealed state never migrates
  // to a different card when sources change.
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>({});
  const studioBusyRef = useRef(false);
  const askGenRef = useRef(0);

  // Live engine/privacy snapshot for the Ask destination line; kept in
  // sync so the line never promises a route that is no longer selected.
  const [askRoute, setAskRoute] = useState(() => ({
    provider: loadOpenJarvisConfig().provider,
    privacy: getPrivacyPrefs(),
    edgeReady: getWebEdgeSnapshot().status === 'ready',
    heliumStatus: getGeminiHeliumStatus(),
  }));
  useEffect(() => {
    const sync = () => {
      const privacy = getPrivacyPrefs();
      setAiContextFlags(privacy.aiContextFlags);
      setAskRoute({
        provider: loadOpenJarvisConfig().provider,
        privacy,
        edgeReady: getWebEdgeSnapshot().status === 'ready',
        heliumStatus: getGeminiHeliumStatus(),
      });
    };
    const unsubEdge = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    return () => {
      unsubEdge();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
    };
  }, []);

  // Voice input + TTS read-aloud
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  // Audio Overview (Web Speech API 2-host dialogue)
  const [speechRate, setSpeechRate] = useState<number>(1.05);
  const [audioStatus, setAudioStatus] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [activeTurnIdx, setActiveTurnIdx] = useState<number>(-1);
  const stopFlagRef = useRef(false);
  const audioGenRef = useRef(0);

  // Export & Import view state
  const nbFileInputRef = useRef<HTMLInputElement | null>(null);
  const [nbSubjectFilter, setNbSubjectFilter] = useState<string>('all');
  // Export defaults follow aiContextFlags; the user can still toggle each
  // category explicitly before copying/downloading a pack.
  const [includeSyllabus, setIncludeSyllabus] = useState(
    () => getPrivacyPrefs().aiContextFlags.roadmap
  );
  const [includeErrors, setIncludeErrors] = useState(
    () => getPrivacyPrefs().aiContextFlags.errors
  );
  const [includeYouTube, setIncludeYouTube] = useState(
    () => getPrivacyPrefs().aiContextFlags.youtube
  );
  // Sessions have no aiContextFlags entry; default OFF like errors/youtube/
  // notes so a manual export never includes session logs unless ticked.
  const [includeSessions, setIncludeSessions] = useState(false);
  const [includeLocalNotes, setIncludeLocalNotes] = useState(
    () => getPrivacyPrefs().aiContextFlags.notes
  );
  const [lastExportIso, setLastExportIso] = useState<string | null>(() => loadLastNotebookExport());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [nbPasteText, setNbPasteText] = useState('');
  const [nbSubject, setNbSubject] = useState(subjects[0]);
  const [nbChapter, setNbChapter] = useState('Imported Notes');
  const [nbParsing, setNbParsing] = useState(false);
  const [nbError, setNbError] = useState<string | null>(null);
  const [nbImportWarning, setNbImportWarning] = useState<string | null>(null);
  const [nbResult, setNbResult] = useState<ParsedNotebookResult | null>(null);
  const parseGenRef = useRef(0);
  const uploadGenRef = useRef(0);
  const nbUploadGenRef = useRef(0);

  useEffect(() => {
    return () => {
      stopFlagRef.current = true;
      audioGenRef.current += 1;
      askGenRef.current += 1;
      parseGenRef.current += 1;
      uploadGenRef.current += 1;
      nbUploadGenRef.current += 1;
      stopLocalSpeech();
      try {
        recRef.current?.stop();
      } catch {
        // Ignore teardown
      }
    };
  }, []);

  // Build unified source catalog (pinned custom notes float to the top)
  const allSources = useMemo<NotebookSourceItem[]>(() => {
    const items: NotebookSourceItem[] = [];
    const sortedNotes = [...customNotes].sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
    });

    for (const note of sortedNotes) {
      items.push({
        id: `note:${note.id}`,
        title: note.title || 'Untitled Note',
        kind: 'note',
        content: note.content,
        meta: `${note.subject} · Note${note.pinned ? ' · Pinned' : ''}`,
        subject: note.subject,
      });
    }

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
        content: content || `YouTube video on ${vid.subject} (${vid.chapter}).`,
        meta: `${vid.subject} · YouTube`,
        subject: vid.subject,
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
    () => allSources.filter((s) => isSourceChecked(s.id)),
    // isSourceChecked reads checkedOverrides + aiContextFlags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allSources, checkedOverrides, aiContextFlags]
  );

  // Accurate citation index map matching activeSources ordering (fixes numbering bug!)
  const citationIndexById = useMemo(() => {
    const map = new Map<string, number>();
    activeSources.forEach((s, idx) => map.set(s.id, idx + 1));
    return map;
  }, [activeSources]);

  const filteredSources = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    return allSources.filter((src) => {
      if (sourceSubjectFilter !== 'all') {
        if (!src.subject || src.subject.toLowerCase() !== sourceSubjectFilter.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      return (
        src.title.toLowerCase().includes(q) ||
        src.content.toLowerCase().includes(q) ||
        (src.meta || '').toLowerCase().includes(q)
      );
    });
  }, [allSources, sourceSearch, sourceSubjectFilter]);

  const selectedSource = selectedSourceId
    ? allSources.find((s) => s.id === selectedSourceId) || null
    : null;
  const selectedCustomNote =
    selectedSourceId && selectedSourceId.startsWith('note:')
      ? customNotes.find((n) => `note:${n.id}` === selectedSourceId) || null
      : null;

  const totalWords = useMemo(
    () => activeSources.reduce((acc, s) => acc + countWords(s.content), 0),
    [activeSources]
  );

  const suggestedQuestions = useMemo(
    () => generateSuggestedQuestions(activeSources),
    [activeSources]
  );
  const studyGuide = useMemo(
    () => buildStudyGuide(`${ws.appName} Notes`, activeSources),
    [ws.appName, activeSources]
  );
  const glossary = useMemo(() => buildGlossary(activeSources), [activeSources]);
  const faqs = useMemo(() => buildFaq(activeSources), [activeSources]);
  const flashcards = useMemo(() => buildFlashcards(activeSources), [activeSources]);
  const audioScript = useMemo<AudioDialogueTurn[]>(
    () => buildAudioOverviewScript(`${ws.appName} Brief`, activeSources),
    [ws.appName, activeSources]
  );

  // Prune state that points at sources which no longer exist (deleted here
  // or in another tab) so the editor/citation never shows a ghost source.
  useEffect(() => {
    const ids = new Set(allSources.map((s) => s.id));
    if (selectedSourceId && !ids.has(selectedSourceId)) {
      setSelectedSourceId(null);
      setConfirmDeleteNoteId(null);
      setCenterMode('ask');
    }
    if (highlightedCitation && !activeSources.some((s) => s.id === highlightedCitation.sourceId)) {
      setHighlightedCitation(null);
    }
    setCheckedOverrides((prev) => {
      const stale = Object.keys(prev).filter((id) => !ids.has(id));
      if (stale.length === 0) return prev;
      const next = { ...prev };
      stale.forEach((id) => delete next[id]);
      return next;
    });
  }, [allSources, activeSources, selectedSourceId, highlightedCitation]);

  // Generated cards already in Grill are never re-sent, whatever changed.
  const unsentStudioCards = useMemo(() => {
    const existing = new Set(
      (state.customGrillCards ?? []).map((c) => flashcardFingerprint(c.question, c.answer))
    );
    const seen = new Set<string>();
    return flashcards.filter((fc) => {
      const key = flashcardFingerprint(fc.question, fc.answer);
      if (existing.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [flashcards, state.customGrillCards]);

  const toggleSource = (id: string) => {
    setCheckedOverrides((prev) => ({
      ...prev,
      [id]: !(prev[id] ?? defaultCheckedForSource(id)),
    }));
  };

  const setAllFilteredChecked = (checked: boolean) => {
    setCheckedOverrides((prev) => {
      const next = { ...prev };
      filteredSources.forEach((s) => {
        next[s.id] = checked;
      });
      return next;
    });
  };

  const openNoteInEditor = (id: string) => {
    setSelectedSourceId(`note:${id}`);
    setEditorPreview(false);
    setCenterMode('editor');
    setMobilePane('chat');
  };

  /** Returns false (with a warning) when the on-device note cap is reached. */
  const ensureNoteCapacity = (): boolean => {
    if (customNotesRef.current.length < MAX_LOCAL_NOTES) return true;
    showToast(
      `Notebook is full (${MAX_LOCAL_NOTES} notes on this device). Download or delete a note before adding another — nothing was overwritten.`,
      'warning'
    );
    return false;
  };

  /** If an exact copy exists, open it instead of creating a duplicate. */
  const openDuplicateIfExists = (candidate: {
    title: string;
    subject: string;
    content: string;
  }): boolean => {
    const existing = findDuplicateCustomNote(customNotesRef.current, candidate);
    if (!existing) return false;
    openNoteInEditor(existing.id);
    showToast(`"${existing.title}" is already in your Notebook — opened the existing note.`, 'info');
    return true;
  };

  const validateNoteFile = (file: File): string | null => {
    if (!/\.(md|txt)$/i.test(file.name)) return 'Use a .txt or .md file.';
    if (file.size > MAX_NOTE_IMPORT_BYTES) {
      return `"${file.name}" is too large to import safely (over ${Math.round(MAX_NOTE_IMPORT_BYTES / 1000)} KB). Split it into smaller files.`;
    }
    return null;
  };

  const handleCreateNewNote = () => {
    if (!ensureNoteCapacity()) return;
    const now = new Date().toISOString();
    const item: LocalCustomNote = {
      id: createLocalNoteId(),
      title: 'Untitled Note',
      subject: sourceSubjectFilter !== 'all' ? sourceSubjectFilter : subjects[0],
      content: '',
      createdAt: now,
      updatedAt: now,
      pinned: false,
    };
    markNotesDirty();
    setCustomNotes((prev) => [item, ...prev]);
    openNoteInEditor(item.id);
    showToast('Created new note — start typing to auto-save.', 'info');
  };

  const updateNoteField = (id: string, patch: Partial<LocalCustomNote>) => {
    const now = new Date().toISOString();
    markNotesDirty();
    setCustomNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: now } : n))
    );
  };

  const deleteCustomNote = (id: string) => {
    markNotesDirty();
    setCustomNotes((prev) => prev.filter((n) => n.id !== id));
    if (selectedSourceId === `note:${id}`) {
      setSelectedSourceId(null);
      setCenterMode('ask');
    }
    setConfirmDeleteNoteId(null);
    showToast('Note deleted.', 'info');
  };

  const handleOpenSource = (srcId: string) => {
    setSelectedSourceId(srcId);
    setEditorPreview(!srcId.startsWith('note:'));
    setCenterMode('editor');
    setMobilePane('chat');
  };

  const handleUploadCustomSource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const invalid = validateNoteFile(file);
    if (invalid) {
      showToast(invalid, 'warning');
      return;
    }
    const gen = ++uploadGenRef.current;
    try {
      const raw = await file.text();
      // A newer upload supersedes this one; don't jump to the older file.
      if (gen !== uploadGenRef.current) return;
      const { content, truncated, originalLength } = truncateNoteContent(raw);
      const candidate = {
        title: file.name.replace(/\.(md|txt)$/i, ''),
        subject: sourceSubjectFilter !== 'all' ? sourceSubjectFilter : subjects[0],
        content,
      };
      if (openDuplicateIfExists(candidate)) return;
      if (!ensureNoteCapacity()) return;
      const now = new Date().toISOString();
      const item: LocalCustomNote = {
        id: createLocalNoteId(),
        ...candidate,
        createdAt: now,
        updatedAt: now,
      };
      markNotesDirty();
      setCustomNotes((prev) => [item, ...prev]);
      openNoteInEditor(item.id);
      if (truncated) {
        showToast(
          `Imported the first ${MAX_LOCAL_NOTE_CHARS.toLocaleString()} of ${originalLength.toLocaleString()} characters from "${file.name}" — the rest was not saved. Split the file to keep it all.`,
          'warning'
        );
      } else {
        showToast(`Imported "${file.name}".`, 'success');
      }
    } catch {
      if (gen === uploadGenRef.current) {
        showToast('Could not read file. Use a .txt or .md file.', 'warning');
      }
    }
  };

  const handleStudioAsk = async (overrideQ?: string) => {
    const q = (overrideQ ?? studioQuery).trim();
    // Busy ref (not just state) so voice callbacks with a stale closure
    // cannot start a second concurrent ask.
    if (!q || studioBusyRef.current) return;
    if (!overrideQ) setStudioQuery('');
    setCenterMode('ask');
    setMobilePane('chat');

    const gen = ++askGenRef.current;
    const sourcesSnapshot = activeSources;
    const historySnapshot = studioMessages.slice(-4).map((m) => ({ role: m.role, content: m.text }));
    const userMsg: ChatTurn = { id: `sq-${createLocalNoteId()}`, role: 'user', text: q };
    setStudioMessages((prev) => [...prev, userMsg]);
    studioBusyRef.current = true;
    setStudioBusy(true);

    try {
      const grounded: GroundedAnswer = answerQuestionFromSources(q, sourcesSnapshot);
      let finalText = grounded.text;
      let engineLabel = 'Local Grounded';

      // Upgrade answer with the selected engine when ready. Cloud and
      // LAN routes are blocked in Private mode / Strict Offline Shield;
      // cloud also requires a ready server or personal key, so a
      // needs-key Ask never sends source excerpts anywhere.
      const cfg = loadOpenJarvisConfig();
      const privacy = getPrivacyPrefs();
      const networkBlocked = privacy.strictOffline || privacy.mode === 'private';
      const heliumStatus = getGeminiHeliumStatus();
      const cloudReady = heliumStatus === 'server-ready' || heliumStatus === 'byok-ready';
      const sourceContext = sourcesSnapshot
        .map((s, i) => `[${i + 1}] ${s.title}: ${s.content.slice(0, 900)}`)
        .join('\n\n')
        .slice(0, 4800);

      if (cfg.provider === 'gemini' && !networkBlocked && cloudReady && sourcesSnapshot.length > 0) {
        try {
          const res = await sendGeminiHeliumChat({
            message: [
              'Answer strictly using the numbered sources below. Cite sources inline as [1], [2]. Keep answers clear and concise. Do NOT call any workspace tools.',
              '',
              'Sources:',
              sourceContext,
              '',
              `Question: ${q}`,
            ].join('\n'),
            history: historySnapshot,
            workspaceContext: {
              mode: 'notebook_grounded_qa',
              sourceTitles: sourcesSnapshot.map((s) => s.title),
            },
            assistantMode: 'general',
            dryRun: true,
          });
          finalText = res.reply;
          engineLabel = `${GEMINI_HELIUM_LABEL} · Grounded`;
        } catch {
          // Graceful fallback to grounded extractor
        }
      } else if (cfg.provider === 'browser-edge' && getWebEdgeSnapshot().status === 'ready' && sourcesSnapshot.length > 0) {
        try {
          const res = await streamWebEdgeChat({
            systemPrompt: `Answer strictly using the numbered sources below. Cite sources inline as [1], [2]. Keep answers concise.\n\n${sourceContext}`,
            history: historySnapshot,
            prompt: q,
          });
          finalText = res.reply;
          engineLabel = `${res.modelUsed} · On-Device`;
        } catch {
          // Graceful fallback to grounded extractor
        }
      } else if (cfg.provider === 'openjarvis' && !networkBlocked && sourcesSnapshot.length > 0) {
        try {
          const res = await sendOpenJarvisChat({
            baseUrl: cfg.baseUrl,
            model: cfg.model,
            systemPrompt: `Answer strictly using the numbered sources below. Cite sources inline as [1], [2]. Keep answers concise.\n\n${sourceContext}`,
            messages: [
              ...historySnapshot,
              { role: 'user', content: q },
            ],
          });
          finalText = res.reply;
          engineLabel = `${res.modelUsed} · Local Server`;
        } catch {
          // Graceful fallback to grounded extractor
        }
      }

      // Discard if the chat was cleared (or a newer ask superseded this one)
      // while the answer was being generated.
      if (gen !== askGenRef.current) return;
      setStudioMessages((prev) => [
        ...prev,
        {
          id: `sa-${createLocalNoteId()}`,
          role: 'assistant',
          text: finalText,
          engineLabel,
          citations: grounded.citations,
        },
      ]);
      if (grounded.citations[0]) setHighlightedCitation(grounded.citations[0]);
    } finally {
      if (gen === askGenRef.current) {
        studioBusyRef.current = false;
        setStudioBusy(false);
      }
    }
  };

  const handleStudioAskRef = useRef(handleStudioAsk);
  useEffect(() => {
    handleStudioAskRef.current = handleStudioAsk;
  });

  const handleVoiceAsk = () => {
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // Ignore
      }
      setListening(false);
      return;
    }
    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      showToast('Voice input is not supported in this browser.', 'warning');
      return;
    }
    stopLocalSpeech();
    setSpeakingId(null);
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      if (recRef.current !== rec) return;
      const text = ev.results?.[0]?.[0]?.transcript?.trim();
      if (text) void handleStudioAskRef.current(text);
    };
    rec.onerror = () => {
      if (recRef.current === rec) setListening(false);
    };
    rec.onend = () => {
      if (recRef.current === rec) setListening(false);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  // Web Speech API 2-host podcast player. Each play/stop bumps a generation
  // so a cancelled utterance's late onend can never advance a newer script.
  const stopAudio = () => {
    audioGenRef.current += 1;
    stopFlagRef.current = true;
    stopLocalSpeech();
    setAudioStatus('idle');
    setActiveTurnIdx(-1);
  };

  // If checked sources change mid-playback the script (and turn indices)
  // change under the player; stop rather than highlight the wrong turn.
  const audioScriptKey = useMemo(
    () => audioScript.map((t) => `${t.speaker}:${t.text}`).join('\n'),
    [audioScript]
  );
  const prevAudioScriptKeyRef = useRef(audioScriptKey);
  useEffect(() => {
    if (prevAudioScriptKeyRef.current === audioScriptKey) return;
    prevAudioScriptKeyRef.current = audioScriptKey;
    if (audioStatus !== 'idle') stopAudio();
    // stopAudio is stable enough for this guard; audioStatus read is current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioScriptKey]);

  const playAudioFrom = (startIndex: number) => {
    if (!ttsSupported) {
      showToast('Speech synthesis is unavailable here — you can still read or download the script.', 'warning');
      return;
    }
    if (audioScript.length === 0) return;

    const gen = ++audioGenRef.current;
    const scriptSnapshot = audioScript;
    window.speechSynthesis.cancel();
    stopFlagRef.current = false;
    setAudioStatus('playing');

    const voices = window.speechSynthesis.getVoices();
    const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    const alexVoice = enVoices[0] || voices[0];
    const samVoice = enVoices[1] || enVoices[0] || voices[0];

    const speakTurn = (idx: number) => {
      if (gen !== audioGenRef.current) return;
      if (stopFlagRef.current || idx >= scriptSnapshot.length) {
        setAudioStatus('idle');
        setActiveTurnIdx(-1);
        return;
      }
      setActiveTurnIdx(idx);
      const turn = scriptSnapshot[idx];
      const utt = new SpeechSynthesisUtterance(turn.text);
      utt.rate = speechRate;
      utt.pitch = turn.speaker === 'Alex' ? 1.02 : 0.94;
      const chosen = turn.speaker === 'Alex' ? alexVoice : samVoice;
      if (chosen) utt.voice = chosen;
      utt.onend = () => {
        if (gen === audioGenRef.current && !stopFlagRef.current) speakTurn(idx + 1);
      };
      utt.onerror = () => {
        if (gen !== audioGenRef.current) return;
        setAudioStatus('idle');
        setActiveTurnIdx(-1);
      };
      window.speechSynthesis.speak(utt);
    };

    speakTurn(startIndex);
  };

  const handleTogglePause = () => {
    if (!ttsSupported) return;
    if (audioStatus === 'playing') {
      window.speechSynthesis.pause();
      setAudioStatus('paused');
    } else if (audioStatus === 'paused') {
      window.speechSynthesis.resume();
      setAudioStatus('playing');
    }
  };

  // Export & Import logic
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
        includeLocalNotes,
        heading: `${ws.appName} — Unified Study Source Pack`,
      }),
    [
      activeLog.pwLectures,
      customNotes,
      filteredYouTube,
      includeErrors,
      includeLocalNotes,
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
  const lastExportLabel = formatShortTimestamp(lastExportIso || undefined);
  // Export readiness: the pack is built from the category toggles + subject
  // scope below, NOT from the checked sources in the Notebook studio.
  const exportCounts = {
    notes: customNotes.filter((n) => matchesSubject(n.subject)).length,
    youtube: filteredYouTube.length,
    roadmap: state.chapters.filter((c) => matchesSubject(c.subject)).length,
    errors: state.errorLog.filter((e) => matchesSubject(e.subject)).length,
    sessions: activeLog.pwLectures.filter((l) => matchesSubject(l.subject)).length,
  };
  const exportCategories = [
    { label: 'Notes', count: exportCounts.notes, included: includeLocalNotes },
    { label: 'YouTube', count: exportCounts.youtube, included: includeYouTube },
    { label: 'Roadmap & Tasks', count: exportCounts.roadmap, included: includeSyllabus },
    { label: ws.errorLogTitle, count: exportCounts.errors, included: includeErrors },
    { label: 'Today Sessions', count: exportCounts.sessions, included: includeSessions },
  ];
  const exportIncludedCategories = exportCategories.filter((c) => c.included);
  const exportItemCount = exportIncludedCategories.reduce((acc, c) => acc + c.count, 0);
  const exportReady = exportIncludedCategories.length > 0 && exportItemCount > 0;
  const exportReadiness = exportReady
    ? `Ready to export: ${exportItemCount} item${exportItemCount === 1 ? '' : 's'} across ${exportIncludedCategories.length} categor${exportIncludedCategories.length === 1 ? 'y' : 'ies'} (${exportIncludedCategories.map((c) => `${c.label} ${c.count}`).join(' · ')}) in ${nbSubjectFilter === 'all' ? 'All Subjects' : nbSubjectFilter} scope.`
    : exportIncludedCategories.length === 0
      ? 'Not ready to export: no categories are selected. Tick at least one category below — the pack would otherwise contain only headings.'
      : `Not ready to export: the selected categories have no items in ${nbSubjectFilter === 'all' ? 'All Subjects' : nbSubjectFilter} scope. Change the subject scope or tick a category that has items.`;

  const copyText = async (key: string, text: string, label: string): Promise<boolean> => {
    try {
      if (!(await copyTextWithFallback(text))) throw new Error("copy failed");
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
      return true;
    } catch {
      showToast('Copy failed.', 'warning');
      return false;
    }
  };

  const handleExportPack = async (kind: 'copy' | 'md' | 'txt') => {
    // Manual export is a user action, but in Private Mode/Shield warn first:
    // the pack leaves the app (clipboard/file) even though linked/cloud
    // sharing is blocked.
    const prefs = getPrivacyPrefs();
    if (
      (prefs.mode === 'private' || prefs.strictOffline) &&
      !window.confirm(
        'Private Mode is on. This source pack will leave the app as a copied/downloaded file. Export anyway?'
      )
    ) {
      return;
    }
    const slug = nbSubjectFilter === 'all' ? 'all' : nbSubjectFilter.toLowerCase().replace(/\s+/g, '-');
    if (kind === 'copy') {
      // Only record an export when the copy actually succeeded.
      if (!(await copyText('nb-pack', packMarkdown, 'Source Pack copied.'))) return;
    } else if (kind === 'md') {
      downloadTextFile(`notes-pack-${slug}-${selectedDate}.md`, packMarkdown, 'text/markdown');
      showToast('Downloaded Markdown source pack.', 'success');
    } else {
      downloadTextFile(`notes-pack-${slug}-${selectedDate}.txt`, packMarkdown, 'text/plain');
      showToast('Downloaded text source pack.', 'success');
    }
    setLastExportIso(markNotebookExportedNow());
  };

  /** Editing import inputs invalidates any earlier extraction result. */
  const invalidateNbResult = () => {
    parseGenRef.current += 1;
    setNbParsing(false);
    setNbResult(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const invalid = validateNoteFile(file);
    if (invalid) {
      setNbError(invalid);
      return;
    }
    const gen = ++nbUploadGenRef.current;
    try {
      const raw = await file.text();
      if (gen !== nbUploadGenRef.current) return;
      const { content, truncated, originalLength } = truncateNoteContent(raw);
      invalidateNbResult();
      setNbPasteText(content);
      setNbError(null);
      setNbImportWarning(
        truncated
          ? `"${file.name}" was truncated to the first ${MAX_LOCAL_NOTE_CHARS.toLocaleString()} of ${originalLength.toLocaleString()} characters. Split the file to import the rest.`
          : null
      );
      showToast(`Loaded "${file.name}".`, truncated ? 'warning' : 'success');
    } catch {
      if (gen === nbUploadGenRef.current) {
        setNbError('Could not read file. Use a .txt or .md file.');
      }
    }
  };

  const dedupeParsedResult = (result: ParsedNotebookResult): ParsedNotebookResult => {
    const seenCards = new Set<string>();
    const seenTasks = new Set<string>();
    return {
      takeaways: result.takeaways,
      flashcards: result.flashcards.filter((c) => {
        const key = flashcardFingerprint(c.question, c.answer);
        if (seenCards.has(key)) return false;
        seenCards.add(key);
        return true;
      }),
      tasks: result.tasks.filter((t) => {
        const key = taskFingerprint(t.title, t.subject);
        if (seenTasks.has(key)) return false;
        seenTasks.add(key);
        return true;
      }),
    };
  };

  const handleParse = async () => {
    const text = nbPasteText.trim();
    if (text.length < 20 || nbParsing) return;
    const subjectSnapshot = nbSubject;
    const chapterSnapshot = nbChapter.trim() || 'Imported Notes';
    const gen = ++parseGenRef.current;
    setNbError(null);
    setNbResult(null);
    setNbParsing(true);
    try {
      const cfg = loadOpenJarvisConfig();
      const privacy = getPrivacyPrefs();
      const networkBlocked = privacy.strictOffline || privacy.mode === 'private';
      const heliumStatus = getGeminiHeliumStatus();
      const cloudReady = heliumStatus === 'server-ready' || heliumStatus === 'byok-ready';
      if (cfg.provider === 'gemini' && !networkBlocked && cloudReady) {
        try {
          const res = await parseNotebookWithGeminiHelium({
            text,
            defaultSubject: subjectSnapshot,
            defaultChapter: chapterSnapshot,
          });
          // Inputs changed mid-parse: this result no longer matches them.
          if (gen !== parseGenRef.current) return;
          setNbResult(
            dedupeParsedResult({
              takeaways: res.takeaways,
              flashcards: res.flashcards.map((c) => ({
                subject: c.subject || subjectSnapshot,
                chapter: c.chapter || chapterSnapshot,
                level: c.level || ws.grillLevels[0] || 'Core',
                question: c.question,
                answer: c.answer,
                formulaCue: c.formulaCue,
              })),
              tasks: res.tasks.map((t) => ({
                title: t.title,
                subject: t.subject || subjectSnapshot,
                status: t.status || 'Needs Practice',
              })),
            })
          );
          showToast(`Extracted with ${GEMINI_HELIUM_LABEL}.`, 'success');
          return;
        } catch {
          if (gen !== parseGenRef.current) return;
          // Graceful fallback to local parser below
        }
      }

      const src: NotebookSourceItem = {
        id: 'paste-local',
        title: chapterSnapshot,
        kind: 'note',
        content: text,
        meta: subjectSnapshot,
        subject: subjectSnapshot,
      };
      const guide = buildStudyGuide(src.title, [src]);
      const localCards = buildFlashcards([src]);
      if (gen !== parseGenRef.current) return;
      setNbResult(
        dedupeParsedResult({
          takeaways: guide.takeaways.slice(0, 4).map((t) => t.text),
          flashcards: localCards.map((c) => ({
            subject: subjectSnapshot,
            chapter: chapterSnapshot,
            level: ws.grillLevels[0] || 'Core',
            question: c.question,
            answer: c.answer,
          })),
          tasks: guide.keyTerms.slice(0, 3).map((k) => ({
            title: `Revise "${k.term}" notes & problems`,
            subject: subjectSnapshot,
            status: 'Needs Practice',
          })),
        })
      );
      showToast('Extracted locally — 100% private.', 'success');
    } finally {
      if (gen === parseGenRef.current) setNbParsing(false);
    }
  };

  const handleSaveImportAsNote = () => {
    const text = nbPasteText.trim();
    if (!text) return;
    const { content, truncated, originalLength } = truncateNoteContent(text);
    const candidate = {
      title: nbChapter.trim() || 'Imported Note',
      subject: nbSubject,
      content,
    };
    if (openDuplicateIfExists(candidate)) {
      setViewMode('studio');
      return;
    }
    if (!ensureNoteCapacity()) return;
    const now = new Date().toISOString();
    const item: LocalCustomNote = {
      id: createLocalNoteId(),
      ...candidate,
      createdAt: now,
      updatedAt: now,
    };
    markNotesDirty();
    setCustomNotes((prev) => [item, ...prev]);
    setViewMode('studio');
    openNoteInEditor(item.id);
    if (truncated) {
      showToast(
        `Saved the first ${MAX_LOCAL_NOTE_CHARS.toLocaleString()} of ${originalLength.toLocaleString()} characters — the rest was not saved.`,
        'warning'
      );
    } else {
      showToast(`Saved "${item.title}" to Notebook.`, 'success');
    }
  };

  // Import buttons act only on items not already in Grill / the roadmap.
  const unsentNbCards = useMemo(() => {
    if (!nbResult) return [];
    const existing = new Set(
      (state.customGrillCards ?? []).map((c) => flashcardFingerprint(c.question, c.answer))
    );
    return nbResult.flashcards.filter(
      (c) => !existing.has(flashcardFingerprint(c.question, c.answer))
    );
  }, [nbResult, state.customGrillCards]);
  const newNbTasks = useMemo(() => {
    if (!nbResult) return [];
    const existing = new Set(state.chapters.map((c) => taskFingerprint(c.title, c.subject)));
    return nbResult.tasks.filter((t) => !existing.has(taskFingerprint(t.title, t.subject)));
  }, [nbResult, state.chapters]);

  // Where an Ask will actually go, mirroring handleStudioAsk's routing.
  const askDestination = (() => {
    const checkedCount = activeSources.length;
    const checkedLabel = `${checkedCount} checked source${checkedCount === 1 ? '' : 's'}`;
    if (checkedCount === 0) {
      return 'Destination: this device only — check a source above to ask across it. Nothing is sent.';
    }
    const networkBlocked =
      askRoute.privacy.strictOffline || askRoute.privacy.mode === 'private';
    if (askRoute.provider === 'browser-edge') {
      return askRoute.edgeReady
        ? `Destination: on-device AI in this browser — your question and excerpts from ${checkedLabel} stay on this device.`
        : 'Destination: this device only (Local Grounded) — the on-device model is not loaded, so nothing is sent.';
    }
    if (networkBlocked) {
      return `Destination: this device only (Local Grounded) — Private/Shield blocks cloud and local-server routes, so excerpts from ${checkedLabel} stay here.`;
    }
    if (askRoute.provider === 'gemini') {
      const cloudReady =
        askRoute.heliumStatus === 'server-ready' || askRoute.heliumStatus === 'byok-ready';
      return cloudReady
        ? `Destination: cloud Personal Assistant — your question and excerpts from ${checkedLabel} will be sent. Unchecked sources stay on this device.`
        : 'Destination: this device only (Local Grounded) — cloud needs a configured server or your key, so nothing is sent.';
    }
    if (askRoute.provider === 'openjarvis') {
      return `Destination: your local server — your question and excerpts from ${checkedLabel} go to that computer on your network, not the cloud. Unchecked sources stay on this device.`;
    }
    return `Destination: this device only (Local Grounded) — excerpts from ${checkedLabel} stay here.`;
  })();

  return (
    <section className="pr-ios-notebook space-y-4">
      {/* Mode Switcher */}
      <div className="pr-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('studio')}
            aria-pressed={viewMode === 'studio'}
            className={`pr-pill inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'studio'
                ? 'bg-primary text-primary-ink font-semibold'
                : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Notebook</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('sync')}
            aria-pressed={viewMode === 'sync'}
            className={`pr-pill inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'sync'
                ? 'bg-primary text-primary-ink font-semibold'
                : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export &amp; Import</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink-muted">
          <span className="tabular-nums" title="Checked sources feed Ask, Guide, Glossary, Cards and Audio. Unchecked sources are not used there. Export uses its own category toggles.">
            <strong className="font-medium text-ink">{activeSources.length}</strong> of {allSources.length} sources checked ·{' '}
            <strong className="font-medium text-ink">{totalWords}</strong> words in checked sources
          </span>
          <button
            type="button"
            onClick={handleCreateNewNote}
            className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
          >
            <Plus className="h-3 w-3" /> New Note
          </button>
        </div>
      </div>

      {noteSaveWarning && (
        <p role="alert" className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
          {noteSaveWarning}
        </p>
      )}

      {viewMode === 'studio' ? (
        <div className={`grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12 ${allSources.length === 0 ? 'items-start' : ''}`}>
          {/* Mobile pane switcher */}
          <div className="pr-ios-notebook-panes grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface p-1 lg:hidden">
            {(
              [
                { id: 'sources', label: 'Sources' },
                { id: 'chat', label: centerMode === 'editor' ? 'Note' : 'Ask' },
                { id: 'dock', label: 'Tools' },
              ] as const
            ).map((pane) => (
              <button
                key={pane.id}
                type="button"
                onClick={() => setMobilePane(pane.id)}
                aria-pressed={mobilePane === pane.id}
                aria-label={`Show ${pane.label} pane`}
                className={`min-h-[44px] rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mobilePane === pane.id
                    ? 'bg-primary text-primary-ink font-semibold'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {pane.label}
              </button>
            ))}
          </div>

          {/* Pane 1: Sources Rail */}
          <aside className={`${mobilePane === 'sources' ? 'block' : 'hidden'} lg:block pr-panel min-w-0 p-4 space-y-3 lg:col-span-4 xl:col-span-3`}>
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
                  title="Upload .txt or .md note"
                  aria-label="Upload text or markdown note"
                  className="pr-btn-radius inline-flex h-11 w-11 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer lg:h-8 lg:w-8"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {allSources.length > 0 && (
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Checked sources feed Ask, Guide, Glossary, Cards &amp; Audio.
                Unchecked sources are left out of those tools
                {(sourceSearch.trim() || sourceSubjectFilter !== 'all') &&
                  ` · showing ${filteredSources.length} matching the current search/filter`}
                .
              </p>
            )}
            {allSources.length > 0 && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                  <input
                    value={sourceSearch}
                    onChange={(e) => setSourceSearch(e.target.value)}
                    inputMode="search" enterKeyHint="search" aria-label="Search notes and sources" placeholder="Search notes & sources…"
                    className="pr-control w-full pl-8 pr-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                  <select
                    value={sourceSubjectFilter}
                    onChange={(e) => setSourceSubjectFilter(e.target.value)}
                    aria-label="Filter sources by subject"
                    className="pr-control min-w-0 flex-1 px-2 py-1 text-[11px]"
                  >
                    <option value="all">All Subjects</option>
                    {subjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const allChecked = filteredSources.every((s) => isSourceChecked(s.id));
                      setAllFilteredChecked(!allChecked);
                    }}
                    aria-label={filteredSources.every((s) => isSourceChecked(s.id)) ? 'Uncheck all matching sources' : 'Check all matching sources'}
                    className="min-h-[44px] px-1.5 py-1 text-[11px] font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {filteredSources.every((s) => isSourceChecked(s.id)) ? 'None' : 'All'}
                  </button>
                </div>
              </div>
            )}

            {allSources.length === 0 ? (
              <div className="pr-card bg-canvas p-3 space-y-2 text-xs leading-relaxed text-ink-secondary">
                <p className="font-semibold text-ink">No sources yet — start with one:</p>
                <ol className="list-decimal space-y-1 pl-4">
                  <li>Tap <strong className="text-ink">New Note</strong> above and write or paste notes, upload a <code className="font-mono">.md/.txt</code> file, or save YouTube videos in the <strong className="text-ink">YouTube</strong> tab.</li>
                  <li>Keep it checked here so Ask, Guide, Cards &amp; Audio can use it.</li>
                  <li>Ask a question, or open the Cards tool and send cards to {ws.navLabels.grill}.</li>
                </ol>
              </div>
            ) : filteredSources.length === 0 ? (
              <div className="space-y-2 py-4 text-center">
                <p className="text-xs text-ink-muted">
                  No sources match this search/filter. Your {allSources.length} source{allSources.length === 1 ? '' : 's'} ({activeSources.length} checked) are unchanged.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSourceSearch('');
                    setSourceSubjectFilter('all');
                  }}
                  className="pr-pill border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  Clear search &amp; filter
                </button>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[58dvh] lg:max-h-[470px] overflow-y-auto pr-0.5 pr-scroll-subtle">
                {filteredSources.map((src) => {
                  const checked = isSourceChecked(src.id);
                  const citeNum = citationIndexById.get(src.id);
                  const isCustom = src.id.startsWith('note:');
                  const isSelected = selectedSourceId === src.id && centerMode === 'editor';
                  const customObj = isCustom ? customNotes.find((n) => `note:${n.id}` === src.id) : undefined;
                  return (
                    <div
                      key={src.id}
                      className={`pr-card p-2 transition-colors ${
                        isSelected
                          ? 'border-primary bg-primary-soft/50'
                          : checked
                            ? 'border-line bg-surface'
                            : 'bg-canvas opacity-65'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <label className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-start justify-center pt-1 sm:min-h-0 sm:min-w-0 sm:pt-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSource(src.id)}
                            aria-label={`Include source ${src.title}`}
                            className="accent-[var(--accent-primary)]"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleOpenSource(src.id)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className="truncate text-xs font-semibold text-ink hover:text-primary">
                            <span className="mr-1 font-mono text-[10px] text-primary">
                              {citeNum ? `[${citeNum}]` : '—'}
                            </span>
                            {src.title}
                          </p>
                          <p className="mt-0.5 text-[10px] text-ink-muted truncate">
                            {src.meta} · {countWords(src.content)}w
                          </p>
                        </button>
                        {customObj && (
                          <button
                            type="button"
                            onClick={() => updateNoteField(customObj.id, { pinned: !customObj.pinned })}
                            aria-label={customObj.pinned ? 'Unpin note' : 'Pin note'}
                            aria-pressed={customObj.pinned}
                            data-compact-target
                            title={customObj.pinned ? 'Unpin note' : 'Pin to top'}
                            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center p-0.5 cursor-pointer lg:min-h-0 lg:min-w-0 ${
                              customObj.pinned ? 'text-primary' : 'text-ink-muted hover:text-ink'
                            }`}
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[10px] leading-relaxed text-ink-muted">
              Click any source name to read or edit it. Checked numbers{' '}
              <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                [1]
              </code>
              ,{' '}
              <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                [2]
              </code>{' '}
              match Q&amp;A citations exactly.
            </p>
          </aside>

          {/* Pane 2: Ask Sources OR Read/Edit Note */}
          <div className={`${mobilePane === 'chat' ? 'flex' : 'hidden'} lg:flex pr-panel pr-short-panel min-w-0 flex-col p-4 lg:col-span-8 xl:col-span-5 ${allSources.length === 0 ? '' : 'min-h-[500px] lg:min-h-[560px]'}`}>
            {/* Center Mode Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="inline-flex items-center gap-1 rounded-full bg-surface-muted/85 p-0.5">
                <button
                  type="button"
                  onClick={() => setCenterMode('ask')}
                  aria-pressed={centerMode === 'ask'}
                  className={`pr-pill min-h-[44px] px-3 py-1 text-xs font-medium cursor-pointer transition-colors ${
                    centerMode === 'ask' ? 'bg-surface font-semibold text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Ask Sources
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedSourceId && allSources[0]) {
                      handleOpenSource(allSources[0].id);
                    } else {
                      setCenterMode('editor');
                    }
                  }}
                  aria-pressed={centerMode === 'editor'}
                  className={`pr-pill min-h-[44px] px-3 py-1 text-xs font-medium cursor-pointer transition-colors ${
                    centerMode === 'editor' ? 'bg-surface font-semibold text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {selectedCustomNote ? 'Edit Note' : 'Read Source'}
                </button>
              </div>
              {centerMode === 'ask' && studioMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    // Invalidate any in-flight answer so it cannot reappear
                    // in the freshly cleared chat.
                    askGenRef.current += 1;
                    studioBusyRef.current = false;
                    setStudioBusy(false);
                    setStudioMessages([]);
                    setHighlightedCitation(null);
                  }}
                  className="inline-flex min-h-[44px] items-center px-2 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                >
                  Clear chat
                </button>
              )}
              {centerMode === 'editor' && selectedSource && (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(
                        new CustomEvent('pr-open-quick-ai', {
                          detail: {
                            prompt: `Summarize and quiz me on "${selectedSource.title}": ${selectedSource.content.slice(0, 320)}`,
                            displayLabel: `Summarize and quiz me on “${selectedSource.title}”`,
                          },
                        })
                      );
                    }}
                    className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3 py-1 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3 text-primary" /> Ask {aiName}
                  </button>
                  <button
                    type="button"
                    disabled={!selectedSource.content.trim()}
                    title={
                      selectedSource.content.trim()
                        ? undefined
                        : 'Write something first to download this note'
                    }
                    onClick={() =>
                      downloadTextFile(
                        `${selectedSource.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'note'}.md`,
                        `# ${selectedSource.title}\n\n${selectedSource.content}`,
                        'text/markdown'
                      )
                    }
                    className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" /> Download .md
                  </button>
                </div>
              )}
            </div>

            {centerMode === 'editor' ? (
              selectedCustomNote ? (
                <div className="flex flex-1 flex-col gap-3 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={selectedCustomNote.title}
                      onChange={(e) => updateNoteField(selectedCustomNote.id, { title: e.target.value })}
                      placeholder="Note title"
                      aria-label="Note title"
                      className="pr-control min-w-0 flex-1 px-3 py-1.5 text-sm font-semibold text-ink"
                    />
                    <select
                      value={selectedCustomNote.subject}
                      onChange={(e) => updateNoteField(selectedCustomNote.id, { subject: e.target.value })}
                      aria-label="Note subject"
                      className="pr-control px-2.5 py-1.5 text-xs text-ink"
                    >
                      {!subjects.includes(selectedCustomNote.subject) && (
                        <option value={selectedCustomNote.subject}>{selectedCustomNote.subject}</option>
                      )}
                      {subjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <div className="inline-flex items-center gap-1 rounded-full bg-surface-muted/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => setEditorPreview(false)}
                        className={`pr-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] cursor-pointer ${
                          !editorPreview ? 'bg-surface font-semibold text-ink' : 'text-ink-muted'
                        }`}
                      >
                        <Edit3 className="h-3 w-3" /> Write
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditorPreview(true)}
                        className={`pr-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] cursor-pointer ${
                          editorPreview ? 'bg-surface font-semibold text-ink' : 'text-ink-muted'
                        }`}
                      >
                        <Eye className="h-3 w-3" /> Preview
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span>
                        {countWords(selectedCustomNote.content)}w
                        {selectedCustomNote.updatedAt
                          ? ` · Saved ${formatShortTimestamp(selectedCustomNote.updatedAt)}`
                          : ''}
                      </span>
                      {confirmDeleteNoteId === selectedCustomNote.id ? (
                        <button
                          type="button"
                          onClick={() => deleteCustomNote(selectedCustomNote.id)}
                          className="font-semibold text-alert hover:underline cursor-pointer"
                        >
                          Confirm delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteNoteId(selectedCustomNote.id)}
                          aria-label="Delete note"
                          className="text-ink-muted hover:text-alert cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {selectedCustomNote.content.length > MAX_LOCAL_NOTE_CHARS && (
                    <p className="pr-card border-primary/40 bg-primary-soft/25 px-3 py-2 text-[11px] text-ink-secondary">
                      Long note ({selectedCustomNote.content.length.toLocaleString()} characters).
                      Imports keep only the first {MAX_LOCAL_NOTE_CHARS.toLocaleString()} characters,
                      so download a .md copy as a backup before moving this note elsewhere.
                    </p>
                  )}

                  {editorPreview ? (
                    <div className="flex-1 overflow-y-auto rounded-2xl border border-line bg-canvas p-4 pr-scroll-subtle max-h-[52dvh] lg:max-h-[400px]">
                      {selectedCustomNote.content.trim() ? (
                        <SimpleMarkdown content={selectedCustomNote.content} className="text-xs text-ink" />
                      ) : (
                        <p className="text-xs text-ink-muted">Nothing written yet. Switch to Write to add content.</p>
                      )}
                    </div>
                  ) : (
                    <textarea
                      value={selectedCustomNote.content}
                      onChange={(e) => updateNoteField(selectedCustomNote.id, { content: e.target.value })}
                      placeholder="Write notes, key formulas, book excerpts, or paste Markdown here — auto-saved privately on this device…"
                      className="pr-control flex-1 pr-short-editor min-h-[340px] w-full resize-none px-3.5 py-3 text-xs leading-relaxed text-ink"
                    />
                  )}
                </div>
              ) : selectedSource ? (
                <div className="flex flex-1 flex-col gap-3 pt-3">
                  <div>
                    <h3 className="pr-heading-sm text-sm font-bold text-ink">{selectedSource.title}</h3>
                    <p className="text-[11px] text-ink-muted">{selectedSource.meta} · Read-only synced source</p>
                  </div>
                  <div className="flex-1 overflow-y-auto rounded-2xl border border-line bg-canvas p-4 pr-scroll-subtle max-h-[54dvh] lg:max-h-[420px]">
                    <SimpleMarkdown content={selectedSource.content} className="text-xs text-ink-secondary" />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const { content, truncated, originalLength } = truncateNoteContent(
                        selectedSource.content
                      );
                      const candidate = {
                        title: `${selectedSource.title} (Copy)`,
                        subject: selectedSource.subject || subjects[0],
                        content,
                      };
                      if (openDuplicateIfExists(candidate)) return;
                      if (!ensureNoteCapacity()) return;
                      const now = new Date().toISOString();
                      const copy: LocalCustomNote = {
                        id: createLocalNoteId(),
                        ...candidate,
                        createdAt: now,
                        updatedAt: now,
                      };
                      markNotesDirty();
                      setCustomNotes((prev) => [copy, ...prev]);
                      openNoteInEditor(copy.id);
                      showToast(
                        truncated
                          ? `Copied the first ${MAX_LOCAL_NOTE_CHARS.toLocaleString()} of ${originalLength.toLocaleString()} characters into an editable note — the rest was not copied.`
                          : 'Copied into an editable note.',
                        truncated ? 'warning' : 'success'
                      );
                    }}
                    className="pr-pill self-start inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" /> Duplicate as Editable Note
                  </button>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                  <p className="text-xs text-ink-muted">Select any source from the left rail or start a new note.</p>
                  <button
                    type="button"
                    onClick={handleCreateNewNote}
                    className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> New Note
                  </button>
                </div>
              )
            ) : (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1 max-h-[52dvh] lg:max-h-[400px] pr-scroll-subtle">
                  {studioMessages.length === 0 ? (
                    <div className="space-y-3 pt-2">
                      {allSources.length === 0 ? (
                        <div className="space-y-2">
                          <p className="text-xs leading-relaxed text-ink-muted">
                            Nothing to ask across yet. Tap New Note above, upload a
                            .md/.txt file, or save a YouTube video first — then check
                            it in Sources and ask here.
                          </p>
                        </div>
                      ) : activeSources.length === 0 ? (
                        <div className="space-y-2">
                          <p className="text-xs leading-relaxed text-ink-muted">
                            No sources are checked, so Ask, Guide, Cards &amp; Audio have
                            nothing to use. Check at least one of your {allSources.length}{' '}
                            source{allSources.length === 1 ? '' : 's'} in the Sources rail —
                            unchecked sources stay out and are not sent anywhere.
                          </p>
                          <button
                            type="button"
                            onClick={() => setMobilePane('sources')}
                            className="pr-pill border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer lg:hidden"
                          >
                            Choose sources
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-ink-muted">
                          Ask anything across your {activeSources.length} checked source{activeSources.length === 1 ? '' : 's'} (of {allSources.length} total):
                        </p>
                      )}
                      {activeSources.length > 0 && (
                      <div className="space-y-1.5">
                        {suggestedQuestions.map((sq) => (
                          <button
                            key={sq}
                            type="button"
                            onClick={() => void handleStudioAsk(sq)}
                            className="pr-card block w-full bg-canvas px-3 py-2 text-left text-xs text-ink hover:border-primary cursor-pointer"
                          >
                            {sq}
                          </button>
                        ))}
                      </div>
                      )}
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
                          {m.role === 'assistant' && m.engineLabel && (
                            <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-ink-muted">
                              <span>{m.engineLabel}</span>
                              {ttsSupported && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (speakingId === m.id) {
                                      stopLocalSpeech();
                                      setSpeakingId(null);
                                    } else {
                                      setSpeakingId(m.id);
                                      speakLocalText(m.text, {
                                        onEnd: () => setSpeakingId((cur) => (cur === m.id ? null : cur)),
                                      });
                                    }
                                  }}
                                  aria-label={speakingId === m.id ? 'Stop reading' : 'Read answer aloud'}
                                  className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                                >
                                  {speakingId === m.id ? (
                                    <VolumeX className="h-3 w-3 text-primary" />
                                  ) : (
                                    <Volume2 className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                          <SimpleMarkdown content={m.text} className="text-xs text-ink" />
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
                  {studioBusy && (
                    <div className="flex items-center gap-2 text-xs text-ink-muted px-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Searching &amp; synthesizing…</span>
                    </div>
                  )}
                </div>

                {highlightedCitation && (
                  <div className="mb-2 pr-card border-primary/40 bg-primary-soft/25 p-2.5 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-primary">
                        [{highlightedCitation.index}] {highlightedCitation.sourceTitle}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSource(highlightedCitation.sourceId)}
                          className="font-medium text-ink hover:text-primary cursor-pointer"
                        >
                          Open source
                        </button>
                        <button
                          type="button"
                          onClick={() => setHighlightedCitation(null)}
                          className="text-ink-muted hover:text-ink cursor-pointer"
                        >
                          Hide
                        </button>
                      </div>
                    </div>
                    <p className="text-ink-secondary">{highlightedCitation.excerpt}</p>
                  </div>
                )}

                <p id="notebook-ask-destination" className="mt-auto border-t border-line pt-3 text-[11px] leading-relaxed text-ink-muted">
                  {askDestination}
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleStudioAsk();
                  }}
                  className="flex items-center gap-2 pt-2"
                >
                  <button
                    type="button"
                    onClick={handleVoiceAsk}
                    aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
                    className={`pr-btn-radius inline-flex h-9 w-9 shrink-0 items-center justify-center border cursor-pointer ${
                      listening
                        ? 'border-alert bg-alert text-alert-ink'
                        : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <label htmlFor="notebook-ask-input" className="sr-only">
                    Ask a question across your checked sources
                  </label>
                  <input
                    id="notebook-ask-input"
                    value={studioQuery}
                    onChange={(e) => setStudioQuery(e.target.value)}
                    placeholder={listening ? 'Listening…' : 'Ask a question across your checked sources…'}
                    aria-describedby="notebook-ask-destination"
                    className="pr-control h-11 min-w-0 flex-1 px-3 text-xs lg:h-9"
                  />
                  <button
                    type="submit"
                    disabled={studioBusy || !studioQuery.trim()}
                    aria-label="Send question"
                    className="pr-btn-radius inline-flex h-11 min-w-11 items-center justify-center lg:h-9 gap-1 border border-primary bg-primary px-3 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </>
            )}
          </div>

          {/* Pane 3: Studio Output Dock */}
          <aside className={`${mobilePane === 'dock' ? 'flex' : 'hidden'} lg:flex pr-panel min-w-0 overflow-hidden p-4 flex-col gap-3 lg:col-span-12 xl:col-span-4 max-h-[68dvh] lg:max-h-[600px]`}>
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
                  aria-pressed={dockTab === t.id}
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

            <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto pr-1 space-y-3 pr-scroll-subtle [overflow-wrap:anywhere]">
              {dockTab === 'guide' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-ink-muted">Auto-generated from checked sources</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={activeSources.length === 0}
                        title={
                          activeSources.length === 0
                            ? 'Check at least one source to copy the study guide'
                            : undefined
                        }
                        onClick={() =>
                          void copyText('guide-md', studyGuide.markdown, 'Study guide copied.')
                        }
                        className="text-[11px] font-medium text-primary cursor-pointer disabled:cursor-not-allowed disabled:text-ink-muted disabled:opacity-50"
                      >
                        {copiedKey === 'guide-md' ? 'Copied guide' : 'Copy guide'}
                      </button>
                      <button
                        type="button"
                        disabled={activeSources.length === 0}
                        title={
                          activeSources.length === 0
                            ? 'Check at least one source to download the study guide'
                            : undefined
                        }
                        onClick={() =>
                          downloadTextFile(`study-guide-${selectedDate}.md`, studyGuide.markdown)
                        }
                        className="text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer disabled:cursor-not-allowed disabled:text-ink-muted disabled:opacity-50"
                      >
                        Guide .md
                      </button>
                    </div>
                  </div>
                  {activeSources.length === 0 && (
                    <div className="space-y-2">
                      <p className="text-xs text-ink-muted">
                        No sources checked yet. Check a note or a saved YouTube video to build the study guide.
                      </p>
                      <button type="button" onClick={() => setMobilePane('sources')} className="pr-pill border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer lg:hidden">Choose sources</button>
                    </div>
                  )}
                  {activeSources.length > 0 && (
                    <div className="pr-card min-w-0 bg-canvas p-3">
                      <SimpleMarkdown content={studyGuide.markdown} className="text-xs" />
                    </div>
                  )}
                </>
              )}

              {dockTab === 'glossary' && (
                <div className="space-y-2">
                  {glossary.length === 0 ? (
                    <div className="space-y-2"><p className="text-xs text-ink-muted">Check sources with text to extract key terms.</p><button type="button" onClick={() => setMobilePane('sources')} className="pr-pill border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer lg:hidden">Choose sources</button></div>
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
                  {flashcards.length === 0 && (
                    <p className="text-xs leading-relaxed text-ink-muted">
                      {activeSources.length === 0
                        ? 'No cards yet — check at least one source in the Sources rail and cards will be generated from it here.'
                        : 'No cards could be generated from the checked sources yet. Add more detail to a checked note (definitions, formulas, steps), then send the cards to ' +
                          ws.navLabels.grill +
                          ' from here.'}
                    </p>
                  )}
                  {activeSources.length === 0 && (
                    <button type="button" onClick={() => setMobilePane('sources')} className="pr-pill border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer lg:hidden">Choose sources</button>
                  )}
                  {flashcards.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={unsentStudioCards.length === 0}
                        onClick={() => {
                          if (unsentStudioCards.length === 0) return;
                          unsentStudioCards.forEach((fc) =>
                            addGrillCard({
                              subject: fc.sourceSubject || subjects[0],
                              chapter: fc.sourceTitle.slice(0, 40),
                              level: ws.grillLevels[0] || 'Core',
                              question: fc.question,
                              answer: fc.answer,
                            })
                          );
                          const skipped = flashcards.length - unsentStudioCards.length;
                          showToast(
                            `Sent ${unsentStudioCards.length} cards to ${ws.navLabels.grill}${
                              skipped > 0 ? ` (${skipped} already there)` : ''
                            }.`,
                            'success'
                          );
                        }}
                        className="pr-pill flex-1 inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-3 py-2 text-xs font-semibold text-primary-ink disabled:opacity-60 cursor-pointer"
                      >
                        {unsentStudioCards.length === 0 ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Sent to {ws.navLabels.grill}
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" /> Send All ({unsentStudioCards.length})
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const keys = faqs.map((f) => flashcardFingerprint(f.question, f.answer));
                          const allOpen = keys.every((k) => revealedCards[k]);
                          const next: Record<string, boolean> = {};
                          if (!allOpen) keys.forEach((k) => { next[k] = true; });
                          setRevealedCards(next);
                        }}
                        className="pr-pill border border-line bg-surface px-2.5 py-2 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                      >
                        {faqs.every((f) => revealedCards[flashcardFingerprint(f.question, f.answer)])
                          ? 'Hide all'
                          : 'Reveal all'}
                      </button>
                    </div>
                  )}
                  {faqs.map((faq) => {
                    const cardKey = flashcardFingerprint(faq.question, faq.answer);
                    const shown = Boolean(revealedCards[cardKey]);
                    return (
                      <button
                        key={cardKey}
                        type="button"
                        onClick={() =>
                          setRevealedCards((prev) => ({ ...prev, [cardKey]: !prev[cardKey] }))
                        }
                        className="pr-card block w-full bg-canvas p-3 text-left text-xs space-y-1.5 hover:border-line-strong cursor-pointer"
                      >
                        <p className="font-semibold text-ink">Q: {faq.question}</p>
                        {shown ? (
                          <p className="border-t border-line pt-1.5 text-ink-secondary leading-relaxed">
                            A: {faq.answer}
                          </p>
                        ) : (
                          <p className="text-[11px] font-medium text-primary">Tap to reveal answer</p>
                        )}
                        <p className="text-[10px] text-ink-muted">
                          [{faq.citationIndex}] {faq.sourceTitle}
                          {faq.sourceSubject ? ` · ${faq.sourceSubject}` : ''}
                        </p>
                      </button>
                    );
                  })}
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
                      Alex &amp; Sam read a grounded recap aloud using your browser&apos;s built-in voice — 100% offline &amp; private.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {audioStatus === 'idle' ? (
                        <button
                          type="button"
                          disabled={audioScript.length === 0}
                          onClick={() => playAudioFrom(0)}
                          className="pr-pill inline-flex items-center gap-1.5 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" /> Play Recap
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={handleTogglePause}
                            className="pr-pill inline-flex items-center gap-1.5 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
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
                            className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-xs text-ink cursor-pointer"
                          >
                            <Square className="h-3 w-3 fill-current" /> Stop
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={audioScript.length === 0}
                        onClick={() => {
                          const md = audioScript
                            .map((t) => `**${t.speaker}:** ${t.text}`)
                            .join('\n\n');
                          downloadTextFile(`audio-overview-${selectedDate}.md`, md);
                        }}
                        className="pr-pill ml-auto inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-secondary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" /> Download script
                      </button>
                    </div>
                  </div>

                  {audioScript.length === 0 && (
                    <div className="space-y-2">
                      <p className="text-xs text-ink-muted">Check at least one source to build the audio recap.</p>
                      <button type="button" onClick={() => setMobilePane('sources')} className="pr-pill border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer lg:hidden">Choose sources</button>
                    </div>
                  )}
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
        /* Export & Import View */
        <div className="space-y-4">
          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="pr-panel min-w-0 p-4 space-y-4 lg:col-span-7 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="pr-heading-sm text-sm font-bold text-ink">1. Build Unified Source Pack</h2>
                  <p className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="h-3 w-3" /> {packWordCount} words (~{packReadMin} min read)
                    </span>
                    {lastExportLabel && <span>· Last exported {lastExportLabel}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenOpenJarvis && (
                    <button
                      type="button"
                      onClick={onOpenOpenJarvis}
                      className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      Local AI
                    </button>
                  )}
                  <a
                    href="https://notebooklm.google.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pr-pill inline-flex items-center gap-1.5 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink"
                  >
                    <span>Open NotebookLM</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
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

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-xs">
                {[
                  { label: `Notes (${exportCounts.notes})`, val: includeLocalNotes, set: setIncludeLocalNotes },
                  { label: `YouTube (${exportCounts.youtube})`, val: includeYouTube, set: setIncludeYouTube },
                  { label: `Roadmap & Tasks (${exportCounts.roadmap})`, val: includeSyllabus, set: setIncludeSyllabus },
                  { label: `${ws.errorLogTitle} (${exportCounts.errors})`, val: includeErrors, set: setIncludeErrors },
                  { label: `Today Sessions (${exportCounts.sessions})`, val: includeSessions, set: setIncludeSessions },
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

              <p
                role={exportReady ? undefined : 'alert'}
                className={`pr-card px-3 py-2 text-[11px] leading-relaxed ${
                  exportReady
                    ? 'border-primary/30 bg-primary-soft/25 text-ink-secondary'
                    : 'border-alert/40 bg-alert-soft text-alert'
                }`}
              >
                {exportReadiness} Export uses these categories and the subject scope —
                not the checked sources in the Notebook studio.
              </p>

              <pre className="pr-control max-h-72 min-w-0 overflow-x-hidden overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed text-ink-secondary pr-scroll-subtle [overflow-wrap:anywhere]">
                {packMarkdown}
              </pre>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!exportReady}
                  title={exportReady ? undefined : 'Select a category with items in this scope before exporting'}
                  onClick={() => handleExportPack('copy')}
                  className="pr-pill inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {copiedKey === 'nb-pack' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'nb-pack' ? 'Copied' : 'Copy Pack'}</span>
                </button>
                <button
                  type="button"
                  disabled={!exportReady}
                  title={exportReady ? undefined : 'Select a category with items in this scope before exporting'}
                  onClick={() => handleExportPack('md')}
                  className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> Download .md
                </button>
                <button
                  type="button"
                  disabled={!exportReady}
                  title={exportReady ? undefined : 'Select a category with items in this scope before exporting'}
                  onClick={() => handleExportPack('txt')}
                  className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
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
                    className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                  >
                    <Youtube className="h-3.5 w-3.5" />
                    <span>
                      {copiedKey === 'nb-yt-urls'
                        ? 'YouTube URLs copied'
                        : `Copy YouTube URLs (${filteredYouTube.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="pr-panel min-w-0 overflow-hidden p-4 space-y-3 lg:col-span-5 sm:p-5">
              <h2 className="pr-heading-sm text-sm font-bold text-ink">Prompts for Google NotebookLM</h2>
              <p className="text-xs text-ink-secondary">
                Paste any prompt below right after uploading your exported source pack:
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
                    <p className="text-xs leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">{tpl.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pr-panel p-4 space-y-3 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  2. Import Back Into Workspace
                </h2>
                <p className="text-xs text-ink-secondary">
                  Paste notes or load a <code className="font-mono">.md</code> / <code className="font-mono">.txt</code> file. Save it as an editable note or extract flashcards &amp; tasks locally.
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
                  className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" /> Load .md / .txt
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-ink-secondary">
                <span>Subject</span>
                <select
                  value={nbSubject}
                  onChange={(e) => {
                    invalidateNbResult();
                    setNbSubject(e.target.value);
                  }}
                  className="pr-control w-full px-3 py-2 text-xs"
                >
                  {!subjects.includes(nbSubject) && <option value={nbSubject}>{nbSubject}</option>}
                  {subjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-ink-secondary">
                <span>Note Title / Tag</span>
                <input
                  value={nbChapter}
                  onChange={(e) => {
                    invalidateNbResult();
                    setNbChapter(e.target.value);
                  }}
                  className="pr-control w-full px-3 py-2 text-xs"
                />
              </label>
            </div>

            <textarea
              rows={5}
              value={nbPasteText}
              onChange={(e) => {
                invalidateNbResult();
                setNbImportWarning(
                  e.target.value.length > MAX_LOCAL_NOTE_CHARS
                    ? `This text is ${e.target.value.length.toLocaleString()} characters. Saving it as a note keeps only the first ${MAX_LOCAL_NOTE_CHARS.toLocaleString()}.`
                    : null
                );
                setNbPasteText(e.target.value);
              }}
              placeholder="Paste your NotebookLM study guide, quiz questions, or notes here…"
              className="pr-control w-full px-3 py-2 text-sm"
            />

            {nbImportWarning && (
              <p role="alert" className="pr-card border-primary/40 bg-primary-soft/25 px-3 py-2 text-xs text-ink-secondary">
                {nbImportWarning}
              </p>
            )}

            {nbError && (
              <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
                {nbError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleParse()}
                disabled={nbParsing || nbPasteText.trim().length < 20}
                className="pr-pill inline-flex items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                {nbParsing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Extracting…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Extract Cards &amp; Tasks</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleSaveImportAsNote}
                disabled={!nbPasteText.trim()}
                className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-4 py-2 text-xs font-medium text-ink hover:border-line-strong disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Save as Editable Note
              </button>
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
                        disabled={unsentNbCards.length === 0}
                        onClick={() => {
                          if (unsentNbCards.length === 0) return;
                          unsentNbCards.forEach((fc) =>
                            addGrillCard({
                              subject: fc.subject || nbSubject,
                              chapter: fc.chapter || nbChapter || 'Imported Notes',
                              level: fc.level || ws.grillLevels[0] || 'Core',
                              question: fc.question,
                              answer: fc.answer,
                              formulaCue: fc.formulaCue || undefined,
                            })
                          );
                          const skipped = nbResult.flashcards.length - unsentNbCards.length;
                          showToast(
                            `Imported ${unsentNbCards.length} cards to ${ws.navLabels.grill}${
                              skipped > 0 ? ` (${skipped} already there)` : ''
                            }.`,
                            'success'
                          );
                        }}
                        className="pr-pill inline-flex items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                      >
                        {unsentNbCards.length === 0 ? (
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
                        disabled={newNbTasks.length === 0}
                        onClick={() => {
                          if (newNbTasks.length === 0) return;
                          newNbTasks.forEach((task) =>
                            addChapter({
                              title: task.title,
                              subject: task.subject || nbSubject,
                              classLevel: 12,
                              status: task.status || 'Needs Practice',
                              isBridge: false,
                              highRoi: true,
                            })
                          );
                          const skipped = nbResult.tasks.length - newNbTasks.length;
                          showToast(
                            `Added ${newNbTasks.length} tasks to roadmap${
                              skipped > 0 ? ` (${skipped} already there)` : ''
                            }.`,
                            'success'
                          );
                        }}
                        className="pr-pill inline-flex items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                      >
                        {newNbTasks.length === 0 ? (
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
