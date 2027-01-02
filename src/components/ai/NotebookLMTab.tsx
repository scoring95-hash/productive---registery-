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
import { getWebEdgeSnapshot, streamWebEdgeChat } from '../../utils/webEdgeAI';
import {
  GEMINI_HELIUM_LABEL,
  parseNotebookWithGeminiHelium,
  sendGeminiHeliumChat,
} from '../../utils/geminiHelium';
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
  generateSuggestedQuestions,
  GroundedAnswer,
  loadLocalCustomNotes,
  LocalCustomNote,
  NotebookCitation,
  NotebookSourceItem,
  saveLocalCustomNotes,
} from '../../utils/notebookEngine';
import { SimpleMarkdown } from '../SimpleMarkdown';
import {
  buildUnifiedContextMarkdown,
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

  useEffect(() => {
    const syncNotes = () => setCustomNotes(loadLocalCustomNotes());
    window.addEventListener('pr-local-data-cleared', syncNotes);
    window.addEventListener('storage', syncNotes);
    return () => {
      window.removeEventListener('pr-local-data-cleared', syncNotes);
      window.removeEventListener('storage', syncNotes);
    };
  }, []);

  useEffect(() => {
    saveLocalCustomNotes(customNotes);
  }, [customNotes]);

  // Source filters & active note/source reader-editor
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceSubjectFilter, setSourceSubjectFilter] = useState<string>('all');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [editorPreview, setEditorPreview] = useState(false);
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(null);
  const customFileRef = useRef<HTMLInputElement | null>(null);

  // Checked sources inside Local Studio
  const [uncheckedIds, setUncheckedIds] = useState<Record<string, boolean>>({});
  const [studioQuery, setStudioQuery] = useState('');
  const [studioBusy, setStudioBusy] = useState(false);
  const [studioMessages, setStudioMessages] = useState<ChatTurn[]>([]);
  const [highlightedCitation, setHighlightedCitation] = useState<NotebookCitation | null>(null);
  const [studioCardsSent, setStudioCardsSent] = useState(false);
  const [revealedCards, setRevealedCards] = useState<Record<number, boolean>>({});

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

  // Export & Import view state
  const nbFileInputRef = useRef<HTMLInputElement | null>(null);
  const [nbSubjectFilter, setNbSubjectFilter] = useState<string>('all');
  const [includeSyllabus, setIncludeSyllabus] = useState(true);
  const [includeErrors, setIncludeErrors] = useState(true);
  const [includeYouTube, setIncludeYouTube] = useState(true);
  const [includeSessions, setIncludeSessions] = useState(true);
  const [includeLocalNotes, setIncludeLocalNotes] = useState(true);
  const [lastExportIso, setLastExportIso] = useState<string | null>(() => loadLastNotebookExport());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [nbPasteText, setNbPasteText] = useState('');
  const [nbSubject, setNbSubject] = useState(subjects[0]);
  const [nbChapter, setNbChapter] = useState('Imported Notes');
  const [nbParsing, setNbParsing] = useState(false);
  const [nbError, setNbError] = useState<string | null>(null);
  const [nbResult, setNbResult] = useState<ParsedNotebookResult | null>(null);
  const [nbCardsImported, setNbCardsImported] = useState(false);
  const [nbTasksImported, setNbTasksImported] = useState(false);

  useEffect(() => {
    return () => {
      stopFlagRef.current = true;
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
    () => allSources.filter((s) => !uncheckedIds[s.id]),
    [allSources, uncheckedIds]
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

  useEffect(() => {
    setStudioCardsSent(false);
    setRevealedCards({});
  }, [activeSources.length]);

  const toggleSource = (id: string) => {
    setUncheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setAllFilteredChecked = (checked: boolean) => {
    setUncheckedIds((prev) => {
      const next = { ...prev };
      filteredSources.forEach((s) => {
        if (checked) delete next[s.id];
        else next[s.id] = true;
      });
      return next;
    });
  };

  const handleCreateNewNote = () => {
    const now = new Date().toISOString();
    const item: LocalCustomNote = {
      id: `n-${Date.now().toString(36)}`,
      title: 'Untitled Note',
      subject: sourceSubjectFilter !== 'all' ? sourceSubjectFilter : subjects[0],
      content: '',
      createdAt: now,
      updatedAt: now,
      pinned: false,
    };
    setCustomNotes((prev) => [item, ...prev]);
    setSelectedSourceId(`note:${item.id}`);
    setEditorPreview(false);
    setCenterMode('editor');
    setMobilePane('chat');
    showToast('Created new note — start typing to auto-save.', 'info');
  };

  const updateNoteField = (id: string, patch: Partial<LocalCustomNote>) => {
    const now = new Date().toISOString();
    setCustomNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: now } : n))
    );
  };

  const deleteCustomNote = (id: string) => {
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
    if (!file) return;
    try {
      const content = (await file.text()).slice(0, 24000);
      const now = new Date().toISOString();
      const item: LocalCustomNote = {
        id: `n-${Date.now().toString(36)}`,
        title: file.name.replace(/\.(md|txt)$/i, ''),
        subject: sourceSubjectFilter !== 'all' ? sourceSubjectFilter : subjects[0],
        content,
        createdAt: now,
        updatedAt: now,
      };
      setCustomNotes((prev) => [item, ...prev]);
      setSelectedSourceId(`note:${item.id}`);
      setEditorPreview(false);
      setCenterMode('editor');
      setMobilePane('chat');
      showToast(`Imported "${file.name}".`, 'success');
    } catch {
      showToast('Could not read file. Use a .txt or .md file.', 'warning');
    } finally {
      e.target.value = '';
    }
  };

  const handleStudioAsk = async (overrideQ?: string) => {
    const q = (overrideQ ?? studioQuery).trim();
    if (!q || studioBusy) return;
    if (!overrideQ) setStudioQuery('');
    setCenterMode('ask');
    setMobilePane('chat');

    const userMsg: ChatTurn = { id: `sq-${Date.now()}`, role: 'user', text: q };
    setStudioMessages((prev) => [...prev, userMsg]);
    setStudioBusy(true);

    try {
      const grounded: GroundedAnswer = answerQuestionFromSources(q, activeSources);
      let finalText = grounded.text;
      let engineLabel = 'Local Grounded';

      // Upgrade answer with active WebGPU / Local Server LLM when ready & online
      const cfg = loadOpenJarvisConfig();
      const sourceContext = activeSources
        .map((s, i) => `[${i + 1}] ${s.title}: ${s.content.slice(0, 900)}`)
        .join('\n\n')
        .slice(0, 4800);

      if (cfg.provider === 'gemini' && activeSources.length > 0) {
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
            history: studioMessages.slice(-4).map((m) => ({ role: m.role, content: m.text })),
            workspaceContext: {
              mode: 'notebook_grounded_qa',
              sourceTitles: activeSources.map((s) => s.title),
            },
            assistantMode: 'general',
            dryRun: true,
          });
          finalText = res.reply;
          engineLabel = `${GEMINI_HELIUM_LABEL} · Grounded`;
        } catch {
          // Graceful fallback to grounded extractor
        }
      } else if (cfg.provider === 'browser-edge' && getWebEdgeSnapshot().status === 'ready' && activeSources.length > 0) {
        try {
          const res = await streamWebEdgeChat({
            systemPrompt: `Answer strictly using the numbered sources below. Cite sources inline as [1], [2]. Keep answers concise.\n\n${sourceContext}`,
            history: studioMessages.slice(-4).map((m) => ({ role: m.role, content: m.text })),
            prompt: q,
          });
          finalText = res.reply;
          engineLabel = `${res.modelUsed} · On-Device`;
        } catch {
          // Graceful fallback to grounded extractor
        }
      } else if (cfg.provider === 'openjarvis' && activeSources.length > 0) {
        try {
          const res = await sendOpenJarvisChat({
            baseUrl: cfg.baseUrl,
            model: cfg.model,
            systemPrompt: `Answer strictly using the numbered sources below. Cite sources inline as [1], [2]. Keep answers concise.\n\n${sourceContext}`,
            messages: [
              ...studioMessages.slice(-4).map((m) => ({ role: m.role, content: m.text })),
              { role: 'user', content: q },
            ],
          });
          finalText = res.reply;
          engineLabel = `${res.modelUsed} · Local Server`;
        } catch {
          // Graceful fallback to grounded extractor
        }
      }

      setStudioMessages((prev) => [
        ...prev,
        {
          id: `sa-${Date.now() + 1}`,
          role: 'assistant',
          text: finalText,
          engineLabel,
          citations: grounded.citations,
        },
      ]);
      if (grounded.citations[0]) setHighlightedCitation(grounded.citations[0]);
    } finally {
      setStudioBusy(false);
    }
  };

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
      const text = ev.results?.[0]?.[0]?.transcript?.trim();
      if (text) void handleStudioAsk(text);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  // Web Speech API 2-host podcast player
  const stopAudio = () => {
    stopFlagRef.current = true;
    stopLocalSpeech();
    setAudioStatus('idle');
    setActiveTurnIdx(-1);
  };

  const playAudioFrom = (startIndex: number) => {
    if (!ttsSupported) {
      showToast('Speech synthesis is unavailable here — you can still read or download the script.', 'warning');
      return;
    }
    if (audioScript.length === 0) return;

    window.speechSynthesis.cancel();
    stopFlagRef.current = false;
    setAudioStatus('playing');

    const voices = window.speechSynthesis.getVoices();
    const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    const alexVoice = enVoices[0] || voices[0];
    const samVoice = enVoices[1] || enVoices[0] || voices[0];

    const speakTurn = (idx: number) => {
      if (stopFlagRef.current || idx >= audioScript.length) {
        setAudioStatus('idle');
        setActiveTurnIdx(-1);
        return;
      }
      setActiveTurnIdx(idx);
      const turn = audioScript[idx];
      const utt = new SpeechSynthesisUtterance(turn.text);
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
      downloadTextFile(`notes-pack-${slug}-${selectedDate}.md`, packMarkdown, 'text/markdown');
      showToast('Downloaded Markdown source pack.', 'success');
    } else {
      downloadTextFile(`notes-pack-${slug}-${selectedDate}.txt`, packMarkdown, 'text/plain');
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

  const handleParse = async () => {
    const text = nbPasteText.trim();
    if (text.length < 20) return;
    setNbError(null);
    setNbCardsImported(false);
    setNbTasksImported(false);
    setNbParsing(true);
    try {
      const cfg = loadOpenJarvisConfig();
      if (cfg.provider === 'gemini') {
        try {
          const res = await parseNotebookWithGeminiHelium({
            text,
            defaultSubject: nbSubject,
            defaultChapter: nbChapter.trim() || 'Imported Notes',
          });
          setNbResult({
            takeaways: res.takeaways,
            flashcards: res.flashcards.map((c) => ({
              subject: c.subject || nbSubject,
              chapter: c.chapter || nbChapter.trim() || 'Imported Notes',
              level: c.level || ws.grillLevels[0] || 'Core',
              question: c.question,
              answer: c.answer,
              formulaCue: c.formulaCue,
            })),
            tasks: res.tasks.map((t) => ({
              title: t.title,
              subject: t.subject || nbSubject,
              status: t.status || 'Needs Practice',
            })),
          });
          showToast(`Extracted with ${GEMINI_HELIUM_LABEL}.`, 'success');
          return;
        } catch {
          // Graceful fallback to local parser below
        }
      }

      const src: NotebookSourceItem = {
        id: 'paste-local',
        title: nbChapter.trim() || 'Pasted Notes',
        kind: 'note',
        content: text,
        meta: nbSubject,
        subject: nbSubject,
      };
      const guide = buildStudyGuide(src.title, [src]);
      const localCards = buildFlashcards([src]);
      setNbResult({
        takeaways: guide.takeaways.slice(0, 4).map((t) => t.text),
        flashcards: localCards.map((c) => ({
          subject: nbSubject,
          chapter: nbChapter.trim() || 'Imported Notes',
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
      showToast('Extracted locally — 100% private.', 'success');
    } finally {
      setNbParsing(false);
    }
  };

  const handleSaveImportAsNote = () => {
    const text = nbPasteText.trim();
    if (!text) return;
    const now = new Date().toISOString();
    const item: LocalCustomNote = {
      id: `n-${Date.now().toString(36)}`,
      title: nbChapter.trim() || 'Imported Note',
      subject: nbSubject,
      content: text.slice(0, 24000),
      createdAt: now,
      updatedAt: now,
    };
    setCustomNotes((prev) => [item, ...prev]);
    setSelectedSourceId(`note:${item.id}`);
    setViewMode('studio');
    setCenterMode('editor');
    setEditorPreview(false);
    showToast(`Saved "${item.title}" to Notebook.`, 'success');
  };

  return (
    <section className="space-y-4">
      {/* Mode Switcher */}
      <div className="pr-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('studio')}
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
          <span className="tabular-nums">
            <strong className="font-medium text-ink">{activeSources.length}</strong>/{allSources.length} checked ·{' '}
            <strong className="font-medium text-ink">{totalWords}</strong> words
          </span>
          <button
            type="button"
            onClick={handleCreateNewNote}
            className="pr-pill inline-flex min-h-[32px] items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
          >
            <Plus className="h-3 w-3" /> New Note
          </button>
        </div>
      </div>

      {viewMode === 'studio' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Mobile pane switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface p-1 lg:hidden">
            {(
              [
                { id: 'sources', label: `Sources (${allSources.length})` },
                { id: 'chat', label: centerMode === 'editor' ? 'Note' : 'Ask' },
                { id: 'dock', label: 'Tools' },
              ] as const
            ).map((pane) => (
              <button
                key={pane.id}
                type="button"
                onClick={() => setMobilePane(pane.id)}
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
          <aside className={`${mobilePane === 'sources' ? 'block' : 'hidden'} lg:block pr-panel p-4 space-y-3 lg:col-span-3`}>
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
                  className="pr-btn-radius inline-flex h-7 w-7 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCreateNewNote}
                  title="Create a new note"
                  aria-label="Create a new note"
                  className="pr-btn-radius inline-flex h-7 w-7 items-center justify-center border border-primary bg-primary-soft text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {allSources.length > 0 && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                  <input
                    value={sourceSearch}
                    onChange={(e) => setSourceSearch(e.target.value)}
                    inputMode="search" enterKeyHint="search" placeholder="Search notes & sources…"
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
                      const allChecked = filteredSources.every((s) => !uncheckedIds[s.id]);
                      setAllFilteredChecked(!allChecked);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {filteredSources.every((s) => !uncheckedIds[s.id]) ? 'None' : 'All'}
                  </button>
                </div>
              </div>
            )}

            {allSources.length === 0 ? (
              <p className="pr-card bg-canvas p-3 text-xs leading-relaxed text-ink-secondary">
                Tap <strong className="text-ink">+ New Note</strong> to start writing, upload a <code className="font-mono">.md/.txt</code> file, or save videos in the <strong className="text-ink">YouTube</strong> tab.
              </p>
            ) : filteredSources.length === 0 ? (
              <p className="py-4 text-center text-xs text-ink-muted">No matching sources.</p>
            ) : (
              <div className="space-y-1.5 max-h-[58dvh] lg:max-h-[470px] overflow-y-auto pr-0.5 pr-scroll-subtle">
                {filteredSources.map((src) => {
                  const checked = !uncheckedIds[src.id];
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
                            data-compact-target
                            title={customObj.pinned ? 'Unpin note' : 'Pin to top'}
                            className={`p-0.5 cursor-pointer ${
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
          <div className={`${mobilePane === 'chat' ? 'flex' : 'hidden'} lg:flex pr-panel pr-short-panel min-h-[500px] lg:min-h-[560px] flex-col p-4 lg:col-span-5`}>
            {/* Center Mode Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="inline-flex items-center gap-1 rounded-full bg-surface-muted/85 p-0.5">
                <button
                  type="button"
                  onClick={() => setCenterMode('ask')}
                  className={`pr-pill px-3 py-1 text-xs font-medium cursor-pointer transition-colors ${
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
                  className={`pr-pill px-3 py-1 text-xs font-medium cursor-pointer transition-colors ${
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
                    onClick={() =>
                      downloadTextFile(
                        `${selectedSource.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'note'}.md`,
                        `# ${selectedSource.title}\n\n${selectedSource.content}`,
                        'text/markdown'
                      )
                    }
                    className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <Download className="h-3 w-3" /> .md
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
                      const now = new Date().toISOString();
                      const copy: LocalCustomNote = {
                        id: `n-${Date.now().toString(36)}`,
                        title: `${selectedSource.title} (Copy)`,
                        subject: selectedSource.subject || subjects[0],
                        content: selectedSource.content.slice(0, 24000),
                        createdAt: now,
                        updatedAt: now,
                      };
                      setCustomNotes((prev) => [copy, ...prev]);
                      setSelectedSourceId(`note:${copy.id}`);
                      setEditorPreview(false);
                      showToast('Copied into an editable note.', 'success');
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
                    className="pr-pill inline-flex items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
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
                      <p className="text-xs text-ink-muted">
                        Ask anything across your {activeSources.length} checked source{activeSources.length === 1 ? '' : 's'} — uses your active AI when ready, otherwise fast offline citation search:
                      </p>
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

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleStudioAsk();
                  }}
                  className="mt-auto flex items-center gap-2 border-t border-line pt-3"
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
                  <input
                    value={studioQuery}
                    onChange={(e) => setStudioQuery(e.target.value)}
                    placeholder={listening ? 'Listening…' : 'Ask a question across your checked sources…'}
                    className="pr-control h-9 flex-1 px-3 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={studioBusy || !studioQuery.trim()}
                    className="pr-btn-radius inline-flex h-9 items-center gap-1 border border-primary bg-primary px-3 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </>
            )}
          </div>

          {/* Pane 3: Studio Output Dock */}
          <aside className={`${mobilePane === 'dock' ? 'flex' : 'hidden'} lg:flex pr-panel p-4 flex-col gap-3 lg:col-span-4 max-h-[68dvh] lg:max-h-[600px]`}>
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
                    <span className="text-[11px] text-ink-muted">Auto-generated from checked sources</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText('guide-md', studyGuide.markdown, 'Study guide copied.')
                        }
                        className="text-[11px] font-medium text-primary cursor-pointer"
                      >
                        {copiedKey === 'guide-md' ? 'Copied' : 'Copy'}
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
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={studioCardsSent}
                        onClick={() => {
                          flashcards.forEach((fc) =>
                            addGrillCard({
                              subject: fc.sourceSubject || subjects[0],
                              chapter: fc.sourceTitle.slice(0, 40),
                              level: ws.grillLevels[0] || 'Core',
                              question: fc.question,
                              answer: fc.answer,
                            })
                          );
                          setStudioCardsSent(true);
                          showToast(`Sent ${flashcards.length} cards to ${ws.navLabels.grill}.`, 'success');
                        }}
                        className="pr-pill flex-1 inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-3 py-2 text-xs font-semibold text-primary-ink disabled:opacity-60 cursor-pointer"
                      >
                        {studioCardsSent ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Sent to {ws.navLabels.grill}
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" /> Send All ({flashcards.length})
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const allOpen = faqs.every((_, i) => revealedCards[i]);
                          const next: Record<number, boolean> = {};
                          if (!allOpen) faqs.forEach((_, i) => { next[i] = true; });
                          setRevealedCards(next);
                        }}
                        className="pr-pill border border-line bg-surface px-2.5 py-2 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
                      >
                        {faqs.every((_, i) => revealedCards[i]) ? 'Hide all' : 'Reveal all'}
                      </button>
                    </div>
                  )}
                  {faqs.map((faq, i) => {
                    const shown = Boolean(revealedCards[i]);
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          setRevealedCards((prev) => ({ ...prev, [i]: !prev[i] }))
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
                        onClick={() => {
                          const md = audioScript
                            .map((t) => `**${t.speaker}:** ${t.text}`)
                            .join('\n\n');
                          downloadTextFile(`audio-overview-${selectedDate}.md`, md);
                        }}
                        className="pr-pill ml-auto inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-secondary cursor-pointer"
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
        /* Export & Import View */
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
                  { label: `Notes (${customNotes.length})`, val: includeLocalNotes, set: setIncludeLocalNotes },
                  { label: `YouTube (${filteredYouTube.length})`, val: includeYouTube, set: setIncludeYouTube },
                  { label: 'Roadmap & Tasks', val: includeSyllabus, set: setIncludeSyllabus },
                  { label: ws.errorLogTitle, val: includeErrors, set: setIncludeErrors },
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
                  className="pr-pill inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                >
                  {copiedKey === 'nb-pack' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'nb-pack' ? 'Copied' : 'Copy Pack'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPack('md')}
                  className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Download .md
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPack('txt')}
                  className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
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
                <span>Note Title / Tag</span>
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
              placeholder="Paste your NotebookLM study guide, quiz questions, or notes here…"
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
                        disabled={nbCardsImported}
                        onClick={() => {
                          nbResult.flashcards.forEach((fc) =>
                            addGrillCard({
                              subject: fc.subject || nbSubject,
                              chapter: fc.chapter || nbChapter || 'Imported Notes',
                              level: fc.level || ws.grillLevels[0] || 'Core',
                              question: fc.question,
                              answer: fc.answer,
                              formulaCue: fc.formulaCue || undefined,
                            })
                          );
                          setNbCardsImported(true);
                          showToast(`Imported ${nbResult.flashcards.length} cards to ${ws.navLabels.grill}.`, 'success');
                        }}
                        className="pr-pill inline-flex items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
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
                        className="pr-pill inline-flex items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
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
