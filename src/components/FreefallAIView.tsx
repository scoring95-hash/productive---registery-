import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  Mic,
  MicOff,
  PlayCircle,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import {
  AiCitation,
  AiProposedAction,
  YouTubeFlashcard,
  YouTubeSource,
} from '../types/study';

type HubMode = 'chat' | 'youtube' | 'notebooklm' | 'desktop';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: AiProposedAction[];
  sources?: AiCitation[];
  error?: boolean;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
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

const FREEFALL_INSTALL_CMD =
  'curl -fsSL https://walidboulanouar.github.io/freefall/install.sh | sh';
const FREEFALL_SOURCE_CMD =
  'git clone https://github.com/walidboulanouar/freefall && cd freefall && make app';

function downloadTextFile(filename: string, content: string, mime = 'text/markdown') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function FreefallAIView() {
  const {
    state,
    selectedDate,
    activeLog,
    showToast,
    addYouTubeSource,
    toggleYouTubeWatched,
    deleteYouTubeSource,
    addGrillCard,
    addChapter,
    addPwLecture,
    applyProposedAction,
  } = useStudy();

  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];

  const [mode, setMode] = useState<HubMode>('chat');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // ---- Chat & Voice state ----
  const [dryRun, setDryRun] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am Freefall AI — your calm, confirmation-first assistant inside Productive Registry. Tell or type what you want to log, plan, quiz, or prep for YouTube and NotebookLM. Every change waits for your approval first.',
    },
  ]);

  // ---- YouTube Studio state ----
  const [ytUrl, setYtUrl] = useState('');
  const [ytSubject, setYtSubject] = useState(subjects[0]);
  const [ytChapter, setYtChapter] = useState('');
  const [ytTranscript, setYtTranscript] = useState('');
  const [ytFetchingMeta, setYtFetchingMeta] = useState(false);
  const [ytAnalyzing, setYtAnalyzing] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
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
    usedTranscript?: boolean;
  } | null>(null);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null);

  // ---- NotebookLM Bridge state ----
  const [includeSyllabus, setIncludeSyllabus] = useState(true);
  const [includeErrors, setIncludeErrors] = useState(true);
  const [includeYouTube, setIncludeYouTube] = useState(true);
  const [includeSessions, setIncludeSessions] = useState(true);
  const [nbPasteText, setNbPasteText] = useState('');
  const [nbSubject, setNbSubject] = useState(subjects[0]);
  const [nbChapter, setNbChapter] = useState('NotebookLM Import');
  const [nbParsing, setNbParsing] = useState(false);
  const [nbError, setNbError] = useState<string | null>(null);
  const [nbResult, setNbResult] = useState<ParsedNotebookResult | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, chatBusy]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore teardown errors
      }
    };
  }, []);

  const copyText = async (key: string, text: string, label = 'Copied to clipboard.') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      showToast('Copy failed. Please select and copy manually.', 'warning');
    }
  };

  // Build concise workspace snapshot for server-side Gemini context
  const workspaceContext = useMemo(() => {
    const pendingChapters = state.chapters
      .filter((c) => c.status !== 'Done')
      .slice(0, 15)
      .map((c) => ({ title: c.title, subject: c.subject, status: c.status, highRoi: c.highRoi }));
    const openErrors = state.errorLog
      .filter((e) => e.status === 'Revisit')
      .slice(0, 8)
      .map((e) => ({ subject: e.subject, chapter: e.chapter, summary: e.summary }));
    const upcomingTests = state.tests
      .filter((t) => t.status === 'Upcoming')
      .slice(0, 5)
      .map((t) => ({ title: t.title, date: t.scheduledDate, scope: t.scope }));
    return {
      appName: ws.appName,
      todayDate: selectedDate,
      subjects: ws.subjects,
      mvdActive: activeLog.mvdActive,
      techMinutesUsed: activeLog.techMinutesUsed,
      todaySessions: activeLog.pwLectures.slice(0, 6).map((l) => ({
        subject: l.subject,
        chapter: l.chapter,
        topic: l.topic,
        durationMin: l.durationMin,
      })),
      pendingChapters,
      openErrors,
      upcomingTests,
      savedYouTubeVideos: youtubeSources.slice(0, 8).map((v) => ({
        title: v.title,
        subject: v.subject,
        chapter: v.chapter,
        watched: v.watched,
      })),
    };
  }, [activeLog, selectedDate, state.chapters, state.errorLog, state.tests, ws.appName, ws.subjects, youtubeSources]);

  const sendChatMessage = async (overrideText?: string) => {
    const prompt = (overrideText ?? chatInput).trim();
    if (!prompt || chatBusy) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
    };
    const nextHistory = [...messages, userMsg].slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!overrideText) setChatInput('');
    setChatBusy(true);

    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: prompt,
          history: nextHistory.slice(0, -1),
          workspaceContext,
          dryRun,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Could not reach Freefall AI.');
      }
      const proposed: AiProposedAction[] = Array.isArray(data.proposedActions)
        ? data.proposedActions.map((a: AiProposedAction) => ({ ...a, status: 'pending' }))
        : [];
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply || 'Done.',
          actions: proposed,
          sources: Array.isArray(data.sources) ? data.sources : [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Something went wrong.',
          error: true,
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const handleVoiceToggle = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice input is not supported in this browser. Type your command instead.', 'warning');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setChatInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
      showToast('Microphone could not capture speech. Check browser mic permissions.', 'warning');
    };
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const handleActionDecision = (
    msgId: string,
    action: AiProposedAction,
    decision: 'apply' | 'dismiss'
  ) => {
    if (decision === 'apply') {
      if (dryRun) {
        showToast('Dry-Run Mode is ON. Turn it off to apply real changes.', 'info');
        return;
      }
      applyProposedAction(action);
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id !== msgId
          ? m
          : {
              ...m,
              actions: (m.actions ?? []).map((a) =>
                a.id === action.id
                  ? { ...a, status: decision === 'apply' ? 'applied' : 'dismissed' }
                  : a
              ),
            }
      )
    );
  };

  // ---- YouTube Handlers ----
  const handleLoadYouTube = async () => {
    if (!ytUrl.trim()) return;
    setYtError(null);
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

  const handleAnalyzeYouTube = async () => {
    if (!ytDraft) return;
    setYtError(null);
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
      setYtDraft((prev) =>
        prev
          ? {
              ...prev,
              summary: data.summary || '',
              keyConcepts: Array.isArray(data.keyConcepts) ? data.keyConcepts : [],
              actionPlan: Array.isArray(data.actionPlan) ? data.actionPlan : [],
              notebookNotes: data.notebookNotes || '',
              flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
              citations: Array.isArray(data.citations) ? data.citations : [],
              usedTranscript: Boolean(data.usedTranscript),
            }
          : prev
      );
      showToast('Video analyzed and study pack ready.', 'success');
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setYtAnalyzing(false);
    }
  };

  const handleSaveDraftToLibrary = () => {
    if (!ytDraft) return;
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
    });
  };

  const handleSelectSavedVideo = (v: YouTubeSource) => {
    setActiveLibraryId(v.id);
    setYtUrl(v.url);
    setYtSubject(v.subject);
    setYtChapter(v.chapter);
    setYtTranscript(v.userNotes || '');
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
    setYtError(null);
  };

  const pushFlashcardsToGrill = (
    cards: YouTubeFlashcard[],
    subject: string,
    chapter: string
  ) => {
    const defaultLevel = ws.grillLevels[0] || 'Core';
    cards.forEach((c) => {
      addGrillCard({
        subject: subject || subjects[0],
        chapter: chapter || 'YouTube Study',
        level: c.level || defaultLevel,
        question: c.question,
        answer: c.answer,
        formulaCue: c.formulaCue || undefined,
      });
    });
    showToast(`Added ${cards.length} flashcard${cards.length === 1 ? '' : 's'} to Grill Me.`, 'success');
  };

  // ---- NotebookLM Source Pack Compiler ----
  const notebookPackMarkdown = useMemo(() => {
    const sections: string[] = [
      `# ${ws.appName} — Study Source Pack for NotebookLM`,
      `Generated on: ${selectedDate}`,
      `Profile: ${ws.profileTag || 'Independent Learner'}`,
      '',
    ];

    if (includeSyllabus) {
      sections.push('## 1. Syllabus & Roadmap');
      if (state.chapters.length === 0) {
        sections.push('_No roadmap items added yet._');
      } else {
        const groups = ['Priority Pending', 'Needs Practice', 'Backlog', 'Done'] as const;
        for (const st of groups) {
          const items = state.chapters.filter((c) => c.status === st);
          if (items.length > 0) {
            sections.push(`\n### ${ws.statusLabels[st] || st}`);
            for (const item of items) {
              sections.push(
                `- **${item.subject}**: ${item.title}${item.highRoi ? ' (High Priority)' : ''}${
                  item.notes ? ` — ${item.notes}` : ''
                }`
              );
            }
          }
        }
      }
      sections.push('');
    }

    if (includeErrors) {
      sections.push(`## 2. ${ws.errorLogTitle}`);
      if (state.errorLog.length === 0) {
        sections.push('_No errors logged yet._');
      } else {
        for (const err of state.errorLog.slice(0, 40)) {
          sections.push(
            `- [${err.status}] **${err.subject} · ${err.chapter}** (${err.mistakeType}): ${err.summary} → *Takeaway:* ${err.takeaway}`
          );
        }
      }
      sections.push('');
    }

    if (includeYouTube) {
      sections.push('## 3. YouTube Lecture Library & AI Notes');
      if (youtubeSources.length === 0) {
        sections.push('_No YouTube sources saved yet. Add videos inside YouTube Studio._');
      } else {
        for (const vid of youtubeSources) {
          sections.push(`\n### ${vid.title}`);
          sections.push(`- Channel: ${vid.author}`);
          sections.push(`- Link: ${vid.url}`);
          sections.push(`- Subject / Chapter: ${vid.subject} · ${vid.chapter}`);
          sections.push(`- Watched: ${vid.watched ? 'Yes' : 'Not yet'}`);
          if (vid.summary) sections.push(`\n**Summary:** ${vid.summary}`);
          if (vid.keyConcepts.length > 0) {
            sections.push('\n**Key Concepts:**');
            vid.keyConcepts.forEach((k) => sections.push(`- ${k}`));
          }
          if (vid.notebookNotes) {
            sections.push(`\n**Detailed Notes:**\n${vid.notebookNotes}`);
          } else if (vid.userNotes) {
            sections.push(`\n**My Notes:**\n${vid.userNotes.slice(0, 1500)}`);
          }
        }
      }
      sections.push('');
    }

    if (includeSessions) {
      sections.push(`## 4. Recent ${ws.sessionPlural} (${selectedDate})`);
      if (activeLog.pwLectures.length === 0) {
        sections.push(`_No ${ws.sessionPlural.toLowerCase()} logged for ${selectedDate}._`);
      } else {
        for (const s of activeLog.pwLectures) {
          sections.push(
            `- **${s.subject} · ${s.chapter}**: ${s.topic} (${s.durationMin}m) — ${ws.pairCheck1Label}: ${
              s.notesRevised ? 'Yes' : 'No'
            }, ${ws.pairCheck2Label}: ${s.dppSolved ? 'Yes' : 'No'}`
          );
        }
      }
      sections.push('');
    }

    return sections.join('\n').trim();
  }, [
    activeLog.pwLectures,
    includeErrors,
    includeSessions,
    includeSyllabus,
    includeYouTube,
    selectedDate,
    state.chapters,
    state.errorLog,
    ws,
    youtubeSources,
  ]);

  const handleParseNotebookLM = async () => {
    setNbError(null);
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
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Could not parse NotebookLM notes.');
      setNbResult({
        takeaways: Array.isArray(data.takeaways) ? data.takeaways : [],
        flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
      });
      showToast('NotebookLM content organized for review.', 'success');
    } catch (err) {
      setNbError(err instanceof Error ? err.message : 'Failed to parse notes.');
    } finally {
      setNbParsing(false);
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  const desktopVoicePrompts = [
    `Open Chrome and go to ${currentOrigin || 'my Productive Registry site'}`,
    'Open YouTube and search for my next lecture on Class 12 Electrostatics',
    'Open Google NotebookLM and create a new notebook for this week’s study pack',
    'Pause my YouTube video and wait while I finish solving these practice questions',
  ];

  const tabs: Array<{ id: HubMode; label: string; icon: React.ReactNode }> = [
    { id: 'chat', label: 'Assistant', icon: <Bot className="h-3.5 w-3.5" /> },
    { id: 'youtube', label: 'YouTube Studio', icon: <Youtube className="h-3.5 w-3.5" /> },
    { id: 'notebooklm', label: 'NotebookLM Bridge', icon: <BookOpen className="h-3.5 w-3.5" /> },
    { id: 'desktop', label: 'Freefall Desktop', icon: <Laptop className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4 animate-soft-in">
      {/* Header */}
      <section className="pr-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-primary">
              Voice & Study Copilot
            </p>
            <h1 className="pr-heading mt-1 text-xl font-bold text-ink sm:text-2xl">
              {ws.navLabels.ai || 'Freefall AI'}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
              Confirmation-first AI inspired by{' '}
              <a
                href="https://github.com/walidboulanouar/freefall"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline underline-offset-2"
              >
                walidboulanouar/freefall
              </a>
              —connected directly to your workspace, YouTube lectures, and Google NotebookLM workflow.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`pr-btn-radius inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-primary bg-primary text-primary-ink'
                      : 'border-line bg-surface-muted/50 text-ink-secondary hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 1. ASSISTANT CHAT & VOICE */}
      {mode === 'chat' && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="pr-panel flex min-h-[520px] flex-col p-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  Freefall Command Desk
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setDryRun((v) => !v)}
                className={`pr-pill inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  dryRun
                    ? 'border-boards bg-boards-soft text-boards'
                    : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Dry-Run: {dryRun ? 'On (preview only)' : 'Off (ask to apply)'}</span>
              </button>
            </div>

            {/* Message Feed */}
            <div className="flex-1 space-y-3 overflow-y-auto py-4 pr-1 max-h-[420px]">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`pr-card max-w-[88%] px-3.5 py-2.5 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'border-primary/40 bg-primary-soft text-ink'
                        : msg.error
                          ? 'border-alert/40 bg-alert-soft text-alert'
                          : 'border-line bg-canvas text-ink'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>

                    {/* Safety Confirmation Cards (Freefall pattern) */}
                    {msg.actions && msg.actions.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-line pt-2.5">
                        <p className="text-[11px] font-medium text-ink-muted">
                          {dryRun
                            ? 'Previewed actions (Dry-Run active)'
                            : 'Confirm before applying'}
                        </p>
                        {msg.actions.map((act) => (
                          <div
                            key={act.id}
                            className="pr-control flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-ink">{act.summary}</span>
                            {act.status === 'applied' ? (
                              <span className="inline-flex items-center gap-1 text-recovery font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Applied
                              </span>
                            ) : act.status === 'dismissed' ? (
                              <span className="text-ink-muted">Dismissed</span>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleActionDecision(msg.id, act, 'apply')}
                                  className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-ink cursor-pointer"
                                >
                                  <Check className="h-3 w-3" /> Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleActionDecision(msg.id, act, 'dismiss')}
                                  className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                                >
                                  <X className="h-3 w-3" /> Skip
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-2 border-t border-line pt-2 text-[11px]">
                        {msg.sources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>{src.title || 'Source'}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {chatBusy && (
                <div className="flex items-center gap-2 text-xs text-ink-secondary px-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span>Thinking through your workspace…</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendChatMessage();
              }}
              className="mt-auto flex items-end gap-2 border-t border-line pt-3"
            >
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-label={listening ? 'Stop voice capture' : 'Start voice command'}
                title={listening ? 'Stop listening' : 'Speak a command'}
                className={`pr-btn-radius inline-flex h-10 w-10 shrink-0 items-center justify-center border transition-colors cursor-pointer ${
                  listening
                    ? 'border-alert bg-alert text-alert-ink'
                    : 'border-line bg-surface-muted/60 text-ink-secondary hover:border-line-strong hover:text-ink'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>

              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendChatMessage();
                  }
                }}
                placeholder={
                  listening
                    ? 'Listening… speak your command'
                    : 'Ask anything or say: "Log my 90-min Physics lecture on Electrostatics with DPP done"'
                }
                className="pr-control min-h-[40px] flex-1 resize-none px-3 py-2 text-sm"
              />

              <button
                type="submit"
                disabled={chatBusy || !chatInput.trim()}
                className="pr-btn-radius inline-flex h-10 shrink-0 items-center gap-1.5 border border-primary bg-primary px-4 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>

          {/* Right Quick Actions & Status */}
          <div className="space-y-4 lg:col-span-4">
            <div className="pr-panel p-4 space-y-3">
              <h3 className="pr-heading-sm text-sm font-bold text-ink">Try a Command</h3>
              <div className="space-y-2">
                {[
                  'Look at my backlog and suggest a calm 3-block plan for today.',
                  `Log a 75-minute ${subjects[0]} session on today's key topic with notes revised.`,
                  `Create 2 Grill Me flashcards for my weakest pending topic in ${subjects[0]}.`,
                  'Turn on Minimum Viable Day mode because I am low on energy today.',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void sendChatMessage(sample)}
                    disabled={chatBusy}
                    className="pr-card w-full bg-canvas px-3 py-2 text-left text-xs text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer disabled:opacity-50"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            <div className="pr-panel p-4 space-y-2.5 text-xs text-ink-secondary">
              <h3 className="pr-heading-sm text-sm font-bold text-ink">Workspace Context</h3>
              <p>
                Freefall AI sees <strong className="text-ink">{state.chapters.filter((c) => c.status !== 'Done').length}</strong> pending roadmap items,{' '}
                <strong className="text-ink">{state.errorLog.filter((e) => e.status === 'Revisit').length}</strong> errors to revisit, and{' '}
                <strong className="text-ink">{youtubeSources.length}</strong> saved YouTube lectures.
              </p>
              <p className="text-ink-muted">
                Safety guarantee: Every proposed action asks for confirmation first—nothing is changed silently.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 2. YOUTUBE STUDIO */}
      {mode === 'youtube' && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="pr-panel p-4 space-y-3 sm:p-5">
              <div>
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  Watch & Analyze a YouTube Lecture
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Paste a YouTube link to play it right here, generate structured study notes and flashcards, and include it in your NotebookLM Source Pack.
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={ytUrl}
                  onChange={(e) => setYtUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="pr-control flex-1 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => void handleLoadYouTube()}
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
                        onClick={handleSaveDraftToLibrary}
                        className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" /> Save to Library
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          addPwLecture(selectedDate, {
                            subject: ytSubject,
                            chapter: ytChapter.trim() || 'YouTube Lecture',
                            topic: ytDraft.title,
                            durationMin: ws.defaultSessionDurationMin || 60,
                            track: 'main12',
                            notesRevised: false,
                            dppSolved: false,
                          });
                        }}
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
                      <span>Chapter or Focus Topic</span>
                      <input
                        value={ytChapter}
                        onChange={(e) => setYtChapter(e.target.value)}
                        placeholder="e.g. Electrostatics, System Design..."
                        className="pr-control w-full px-3 py-2 text-xs"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1 text-xs text-ink-secondary">
                    <span>Optional: Paste Transcript or Your Raw Notes (for deeper accuracy)</span>
                    <textarea
                      rows={4}
                      value={ytTranscript}
                      onChange={(e) => setYtTranscript(e.target.value)}
                      placeholder="Paste YouTube transcript text or lecture bullets here (optional)…"
                      className="pr-control w-full px-3 py-2 text-xs"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAnalyzeYouTube()}
                      disabled={ytAnalyzing}
                      className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
                    >
                      {ytAnalyzing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{ytAnalyzing ? 'Analyzing Video…' : 'Analyze with AI'}</span>
                    </button>
                    <a
                      href={ytDraft.url}
                      target="_blank"
                      rel="noreferrer"
                      className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open on YouTube
                    </a>
                  </div>

                  {/* Analysis Output */}
                  {(ytDraft.summary || ytDraft.keyConcepts.length > 0) && (
                    <div className="pr-card bg-canvas p-4 space-y-4">
                      <div>
                        <p className="text-xs font-semibold text-ink">AI Summary</p>
                        <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                          {ytDraft.summary}
                        </p>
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
                              Generated Active-Recall Cards ({ytDraft.flashcards.length})
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                pushFlashcardsToGrill(
                                  ytDraft.flashcards,
                                  ytSubject,
                                  ytChapter || ytDraft.title
                                )
                              }
                              className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                            >
                              <Plus className="h-3 w-3" /> Send all to {ws.navLabels.grill}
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
                                void copyText('yt-nb', ytDraft.notebookNotes, 'Copied NotebookLM notes.')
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

                      {ytDraft.citations.length > 0 && (
                        <div className="flex flex-wrap gap-2 border-t border-line pt-2 text-[11px]">
                          {ytDraft.citations.map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>{src.title || 'Reference'}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Saved YouTube Library */}
          <div className="pr-panel p-4 space-y-3 lg:col-span-4">
            <div className="flex items-center justify-between">
              <h3 className="pr-heading-sm text-sm font-bold text-ink">
                Study Video Library ({youtubeSources.length})
              </h3>
            </div>

            {youtubeSources.length === 0 ? (
              <p className="pr-card bg-canvas p-4 text-xs leading-relaxed text-ink-secondary">
                No videos saved yet. Load a YouTube lecture on the left and click{' '}
                <strong className="text-ink">Save to Library</strong> to keep its notes ready for your NotebookLM Source Pack.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
                {youtubeSources.map((vid) => {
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
                        onClick={() => handleSelectSavedVideo(vid)}
                        className="flex w-full items-start gap-2.5 text-left cursor-pointer"
                      >
                        <img
                          src={vid.thumbnailUrl}
                          alt=""
                          className="h-12 w-20 shrink-0 rounded-md object-cover border border-line"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-xs font-semibold text-ink">
                            {vid.title}
                          </p>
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
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3. NOTEBOOKLM BRIDGE */}
      {mode === 'notebooklm' && (
        <section className="space-y-4">
          <div className="pr-card border-primary/35 bg-primary-soft/30 px-4 py-3 text-xs leading-relaxed text-ink">
            <strong>How NotebookLM connects:</strong> Google NotebookLM does not offer a public automatic sync API yet. This bridge builds a clean, ready-to-upload <strong>Source Pack</strong> of your workspace + YouTube notes in one click, and lets you paste NotebookLM outputs back to create flashcards and tasks automatically.
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Export to NotebookLM */}
            <div className="pr-panel p-4 space-y-4 lg:col-span-7 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  1. Build NotebookLM Source Pack
                </h2>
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

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                {[
                  { label: 'Syllabus & Backlog', val: includeSyllabus, set: setIncludeSyllabus },
                  { label: ws.errorLogTitle, val: includeErrors, set: setIncludeErrors },
                  { label: `YouTube Notes (${youtubeSources.length})`, val: includeYouTube, set: setIncludeYouTube },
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

              <pre className="pr-control max-h-72 overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed text-ink-secondary">
                {notebookPackMarkdown}
              </pre>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void copyText('nb-pack', notebookPackMarkdown, 'Source Pack copied for NotebookLM.')
                  }
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3.5 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copiedKey === 'nb-pack' ? 'Copied' : 'Copy Markdown'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(`notebooklm-source-pack-${selectedDate}.md`, notebookPackMarkdown, 'text/markdown')
                  }
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Download .md
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(`notebooklm-source-pack-${selectedDate}.txt`, notebookPackMarkdown, 'text/plain')
                  }
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Download .txt
                </button>
              </div>
            </div>

            {/* Prompt Templates */}
            <div className="pr-panel p-4 space-y-3 lg:col-span-5 sm:p-5">
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                Ready Prompts to Paste in NotebookLM
              </h2>
              <p className="text-xs text-ink-secondary">
                Upload your Source Pack (plus YouTube links) into NotebookLM, then ask one of these:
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

          {/* Import back from NotebookLM */}
          <div className="pr-panel p-4 space-y-3 sm:p-5">
            <div>
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                2. Paste Back from NotebookLM → Turn Into Flashcards & Tasks
              </h2>
              <p className="text-xs text-ink-secondary">
                Copy any Study Guide, FAQ, or Quiz from NotebookLM and paste it here. Freefall AI turns it into reviewable flashcards and roadmap tasks.
              </p>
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

            <button
              type="button"
              onClick={() => void handleParseNotebookLM()}
              disabled={nbParsing || nbPasteText.trim().length < 20}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
            >
              {nbParsing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{nbParsing ? 'Extracting…' : 'Extract Flashcards & Tasks'}</span>
            </button>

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
                          showToast(`Imported ${nbResult.flashcards.length} cards to Grill Me.`, 'success');
                        }}
                        className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> Import All to {ws.navLabels.grill}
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
                          showToast(`Added ${nbResult.tasks.length} tasks to roadmap.`, 'success');
                        }}
                        className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> Add All to {ws.navLabels.syllabus}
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
        </section>
      )}

      {/* 4. FREEFALL DESKTOP COMPANION */}
      {mode === 'desktop' && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="pr-panel p-4 space-y-4 lg:col-span-7 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="pr-heading-sm text-sm font-bold text-ink">
                  Connect Native Freefall Desktop (Optional)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  The open-source{' '}
                  <strong className="text-ink">walidboulanouar/freefall</strong> repo is a native desktop voice and screen-control agent (macOS 14+ Apple Silicon, plus early Windows/Linux previews). Browsers cannot click across OS apps directly—installing Freefall Desktop lets it open YouTube, NotebookLM, and this website by voice.
                </p>
              </div>
              <a
                href="https://github.com/walidboulanouar/freefall"
                target="_blank"
                rel="noreferrer"
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong whitespace-nowrap"
              >
                <span>View GitHub Repo</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-ink">Quick Install (macOS / Linux)</p>
                <button
                  type="button"
                  onClick={() => void copyText('ff-install', FREEFALL_INSTALL_CMD, 'Install command copied.')}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> {copiedKey === 'ff-install' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="pr-control overflow-x-auto px-3 py-2.5 font-mono text-xs text-ink">
                {FREEFALL_INSTALL_CMD}
              </pre>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-ink">Build From Source</p>
                <button
                  type="button"
                  onClick={() => void copyText('ff-source', FREEFALL_SOURCE_CMD, 'Build command copied.')}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> {copiedKey === 'ff-source' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="pr-control overflow-x-auto px-3 py-2.5 font-mono text-xs text-ink">
                {FREEFALL_SOURCE_CMD}
              </pre>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
              {[
                { title: 'Dry-Run Mode', body: 'Preview every click or command before Freefall executes it.' },
                { title: 'Password Masking', body: 'Automatically blacks out password fields and managers from screen frames.' },
                { title: 'Action Confirmations', body: 'Asks before sending messages, making payments, or deleting files.' },
                { title: 'Instant Kill Switch', body: 'Press Esc twice within 1 second (or move your mouse) to stop immediately.' },
              ].map((feat) => (
                <div key={feat.title} className="pr-card bg-canvas p-3">
                  <p className="font-semibold text-ink">{feat.title}</p>
                  <p className="mt-0.5 text-ink-secondary">{feat.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="pr-panel p-4 space-y-3 lg:col-span-5 sm:p-5">
            <h3 className="pr-heading-sm text-sm font-bold text-ink">
              Voice Commands for Freefall Desktop
            </h3>
            <p className="text-xs text-ink-secondary">
              Once Freefall Desktop is running on your computer (with Gemini, Claude, OpenAI, or local Ollama), say or copy these commands:
            </p>
            <div className="space-y-2">
              {desktopVoicePrompts.map((cmd, i) => (
                <div key={cmd} className="pr-card flex items-start justify-between gap-2 bg-canvas p-3">
                  <p className="text-xs leading-relaxed text-ink">{cmd}</p>
                  <button
                    type="button"
                    onClick={() => void copyText(`vc-${i}`, cmd, 'Voice command copied.')}
                    className="shrink-0 text-primary cursor-pointer"
                    aria-label="Copy voice command"
                  >
                    {copiedKey === `vc-${i}` ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-ink-muted">
              License: MIT · Built by walidboulanouar. Supports OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, and local Ollama models.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
