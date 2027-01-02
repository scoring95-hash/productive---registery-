import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  Layers,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  isSpeechSynthesisSupported,
  speakLocalText,
  stopLocalSpeech,
} from '../../utils/localVoice';
import { useStudy } from '../../context/StudyContext';
import { AiProposedAction } from '../../types/study';
import {
  AiChatMessage,
  AiChatThread,
  AssistantMode,
  createNewThread,
  deriveThreadTitle,
  getActionDestination,
  loadAiThreads,
  saveAiThreads,
  WELCOME_MESSAGE,
} from '../../utils/aiChatStorage';
import { LocalArtifact, runLocalCoach } from '../../utils/localCoach';
import { loadLocalCustomNotes } from '../../utils/notebookEngine';
import {
  AiProviderId,
  loadOpenJarvisConfig,
  saveOpenJarvisConfig,
  sendOpenJarvisChat,
} from '../../utils/openJarvis';
import {
  getWebEdgeSnapshot,
  streamWebEdgeChat,
  subscribeWebEdge,
} from '../../utils/webEdgeAI';
import {
  GEMINI_HELIUM_LABEL,
  getGeminiHeliumStatus,
  getGeminiStatusMeta,
  sendGeminiHeliumChat,
} from '../../utils/geminiHelium';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { getNextBestAction } from '../../utils/nextAction';
import {
  downloadTextFile,
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
  useCompactAiContext,
} from './shared';

const ASSISTANT_MODES: Array<{ id: AssistantMode; label: string; hint: string }> = [
  { id: 'general', label: 'General', hint: 'Balanced & practical' },
  { id: 'coach', label: 'Coach', hint: '3-block daily plan' },
  { id: 'quiz', label: 'Quiz Me', hint: 'Active-recall drills' },
  { id: 'simple', label: 'Simple', hint: 'Plain everyday language' },
];

const PROVIDER_META: Record<
  AiProviderId,
  { label: string; short: string; badge: string; hint: string }
> = {
  gemini: {
    label: 'Personal Assistant',
    short: 'Personal Assistant',
    badge: 'System AI',
    hint: 'Fast built-in cloud reasoning powered by your Personal Assistant through the app server.',
  },
  'local-coach': {
    label: 'Local Coach',
    short: 'Local Coach',
    badge: 'Offline',
    hint: 'Instant offline helper to plan your day, quiz yourself, and log sessions.',
  },
  'browser-edge': {
    label: 'On-Device AI',
    short: 'On-Device AI',
    badge: 'In Browser',
    hint: 'Runs a private Gemma model directly in your browser using WebGPU.',
  },
  openjarvis: {
    label: 'Local Server',
    short: 'Local Server',
    badge: 'Self-hosted',
    hint: 'Connects to OpenJarvis, Ollama, or LiteRT-LM running on your computer.',
  },
};

export function AiAssistantTab({
  briefingSignal,
  onBriefingConsumed,
  onOpenOpenJarvis,
  onOpenNotebookLM,
}: {
  briefingSignal: number;
  onBriefingConsumed?: () => void;
  onOpenOpenJarvis?: () => void;
  onOpenNotebookLM?: () => void;
}) {
  const {
    state,
    selectedDate,
    setActiveTab,
    showToast,
    applyProposedAction,
    canUndoHelium,
    undoLastHeliumRun,
  } = useStudy();
  const contextSummary = useMemo(
    () => getNextBestAction(state, selectedDate),
    [state, selectedDate]
  );
  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];
  const compactContext = useCompactAiContext();

  const [threads, setThreads] = useState<AiChatThread[]>(() => loadAiThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => loadAiThreads()[0]?.id || 'default');
  const [showThreadsDrawer, setShowThreadsDrawer] = useState(false);

  const [provider, setProvider] = useState<AiProviderId>(() => loadOpenJarvisConfig().provider);
  const [ojConfig, setOjConfig] = useState(() => loadOpenJarvisConfig());
  const [webEdgeSnap, setWebEdgeSnap] = useState(() => getWebEdgeSnapshot());
  const [heliumStatus, setHeliumStatus] = useState(() => getGeminiHeliumStatus());

  useEffect(() => {
    return subscribeWebEdge(() => setWebEdgeSnap(getWebEdgeSnapshot()));
  }, []);

  const [assistantMode, setAssistantMode] = useState<AssistantMode>('general');
  const [dryRun, setDryRun] = useState(false);
  const [ctxFlags, setCtxFlags] = useState({
    roadmap: true,
    errors: true,
    youtube: true,
    notes: true,
  });

  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

  // Claude-style Artifact Inspector Side Panel
  const [activeArtifact, setActiveArtifact] = useState<LocalArtifact | null>(null);
  const [artifactView, setArtifactView] = useState<'preview' | 'raw'>('preview');

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastBriefingRef = useRef<number>(0);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0],
    [threads, activeThreadId]
  );
  const messages = activeThread?.messages ?? [WELCOME_MESSAGE];

  useEffect(() => {
    saveAiThreads(threads);
  }, [threads]);

  useEffect(() => {
    const onSync = () => {
      const updated = loadAiThreads();
      setThreads(updated);
    };
    const onOjSync = () => {
      const cfg = loadOpenJarvisConfig();
      setOjConfig(cfg);
      setProvider(cfg.provider);
    };
    const onGeminiSync = () => {
      setHeliumStatus(getGeminiHeliumStatus());
    };
    window.addEventListener('pr-ai-chat-updated', onSync);
    window.addEventListener('pr-local-data-cleared', onSync);
    window.addEventListener('pr-openjarvis-config-updated', onOjSync);
    window.addEventListener('pr-gemini-status-updated', onGeminiSync);
    window.addEventListener('pr-gemini-config-updated', onGeminiSync);
    window.addEventListener('pr-privacy-prefs-updated', onGeminiSync);
    return () => {
      window.removeEventListener('pr-ai-chat-updated', onSync);
      window.removeEventListener('pr-local-data-cleared', onSync);
      window.removeEventListener('pr-openjarvis-config-updated', onOjSync);
      window.removeEventListener('pr-gemini-status-updated', onGeminiSync);
      window.removeEventListener('pr-gemini-config-updated', onGeminiSync);
      window.removeEventListener('pr-privacy-prefs-updated', onGeminiSync);
    };
  }, []);

  useEffect(() => {
    const end = chatEndRef.current;
    const scroller = end?.closest<HTMLElement>('.pr-scroll-subtle');
    if (!end || !scroller) return;
    const nearBottom =
      scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 240;
    if (!nearBottom && messages.length > 1) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  }, [messages.length, chatBusy, activeThreadId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopLocalSpeech();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, []);

  // Keep latest artifact visible when switching threads
  useEffect(() => {
    const latestWithArt = [...messages].reverse().find((m) => m.artifact);
    if (latestWithArt?.artifact) {
      setActiveArtifact(latestWithArt.artifact);
    } else {
      setActiveArtifact(null);
    }
  }, [activeThreadId]);

  const updateActiveMessages = (updater: (prev: AiChatMessage[]) => AiChatMessage[]) => {
    setThreads((prevThreads) => {
      const targetId = prevThreads.some((t) => t.id === activeThreadId)
        ? activeThreadId
        : prevThreads[0]?.id;
      return prevThreads.map((t) => {
        if (t.id !== targetId) return t;
        const nextMsgs = updater(t.messages);
        const autoTitle =
          t.title === 'New conversation' || t.title === 'Workspace Chat'
            ? deriveThreadTitle(nextMsgs)
            : t.title;
        return {
          ...t,
          title: autoTitle,
          updatedAt: new Date().toISOString(),
          messages: nextMsgs,
        };
      });
    });
  };

  const handleSelectProvider = (next: AiProviderId) => {
    setProvider(next);
    const cfg = loadOpenJarvisConfig();
    saveOpenJarvisConfig({ ...cfg, provider: next });
    showToast(`Switched AI engine to ${PROVIDER_META[next].label}.`, 'info');
  };

  const handleNewThread = () => {
    const fresh = createNewThread();
    setThreads((prev) => [fresh, ...prev].slice(0, 20));
    setActiveThreadId(fresh.id);
    setActiveArtifact(null);
    setShowThreadsDrawer(false);
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createNewThread('Workspace Chat');
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === id) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
    showToast('Conversation removed.', 'info');
  };

  const copyText = async (key: string, text: string, label = 'Copied.') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed. Please select text manually.', 'warning');
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setChatBusy(false);
  };

  const buildScopedContext = () => {
    const localNotes = ctxFlags.notes ? loadLocalCustomNotes() : [];
    return {
      ...compactContext,
      pendingChapters: ctxFlags.roadmap ? compactContext.pendingChapters : [],
      openErrors: ctxFlags.errors ? compactContext.openErrors : [],
      videos: ctxFlags.youtube ? compactContext.videos : [],
      localNotes: localNotes.slice(0, 5).map((n) => ({
        t: n.title,
        s: n.subject,
        c: n.content.slice(0, 400),
      })),
    };
  };

  const sendMessage = async (
    overrideText?: string,
    forceMode?: AssistantMode,
    isRetry = false,
    forceProvider?: AiProviderId
  ) => {
    const prompt = (overrideText ?? chatInput).trim();
    if (!prompt || chatBusy) return;

    const chosenMode = forceMode ?? assistantMode;
    const requestedProvider = forceProvider ?? provider;
    // Seamless fallback: with no Gemini key configured, answer instantly
    // with the offline Local Coach instead of showing a setup error.
    const geminiNeedsKey =
      requestedProvider === 'gemini' && getGeminiHeliumStatus() === 'needs-key';
    const chosenProvider: AiProviderId = geminiNeedsKey
      ? 'local-coach'
      : requestedProvider;
    setLastPrompt(prompt);

    const historySnapshot = isRetry ? messages.slice(0, -1) : messages;
    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
    };

    if (isRetry) {
      updateActiveMessages(() => historySnapshot);
    } else {
      updateActiveMessages((prev) => [...prev, userMsg]);
      if (!overrideText) setChatInput('');
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setChatBusy(true);

    try {
      if (chosenProvider === 'gemini') {
        const scopedCtx = buildScopedContext();
        const gemRes = await sendGeminiHeliumChat({
          message: prompt,
          history: historySnapshot.slice(-10).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          workspaceContext: scopedCtx,
          assistantMode: chosenMode,
          dryRun,
          signal: controller.signal,
        });

        const artifact: LocalArtifact | undefined =
          gemRes.reply.length > 260 && /^#+\s|\n-\s|\n\d\.\s/m.test(gemRes.reply)
            ? {
                id: `gem-art-${Date.now()}`,
                title: prompt.slice(0, 38) || GEMINI_HELIUM_LABEL,
                kind: chosenMode === 'quiz' ? 'quiz' : chosenMode === 'coach' ? 'plan' : 'notes',
                markdown: gemRes.reply,
              }
            : undefined;

        updateActiveMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            provider: 'gemini',
            model: gemRes.model,
            content: gemRes.reply,
            actions: gemRes.proposedActions,
            sources: gemRes.sources,
            artifact,
            createdAt: new Date().toISOString(),
          },
        ]);
        if (artifact) {
          setActiveArtifact(artifact);
          setArtifactView('preview');
        }
        return;
      }

      if (chosenProvider === 'local-coach') {
        const localRes = runLocalCoach({
          prompt,
          mode: chosenMode,
          state,
          selectedDate,
          localNotes: ctxFlags.notes ? loadLocalCustomNotes() : [],
        });
        const assistantMsg: AiChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          provider: 'local-coach',
          content: geminiNeedsKey
            ? `Answered privately with Local Coach — add a free Gemini key in Assistant → Engines anytime for deeper reasoning.\n\n${localRes.reply}`
            : localRes.reply,
          actions: localRes.actions,
          artifact: localRes.artifact,
          createdAt: new Date().toISOString(),
        };
        updateActiveMessages((prev) => [...prev, assistantMsg]);
        if (localRes.artifact) {
          setActiveArtifact(localRes.artifact);
          setArtifactView('preview');
        }
        return;
      }

      if (chosenProvider === 'browser-edge') {
        const scopedCtx = buildScopedContext();
        const modeNote: Record<AssistantMode, string> = {
          general: 'Be calm, concise, and practical.',
          coach: 'Give a crisp 3-block daily plan in Markdown.',
          quiz: 'Ask 2–3 short active-recall questions with brief answers.',
          simple: 'Explain in plain everyday language with zero jargon.',
        };
        const sysPrompt = [
          `You are Gemma running privately on-device inside ${ws.appName}.`,
          modeNote[chosenMode],
          `Keep responses compact and helpful.`,
          `Context JSON: ${JSON.stringify(scopedCtx).slice(0, 2200)}`,
        ].join('\n\n');

        const msgId = `a-${Date.now()}`;
        const createdAt = new Date().toISOString();
        let placeholderAdded = false;

        const edgeRes = await streamWebEdgeChat({
          systemPrompt: sysPrompt,
          history: historySnapshot.slice(-4).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          prompt,
          signal: controller.signal,
          onDelta: (partial) => {
            if (!placeholderAdded) {
              placeholderAdded = true;
              updateActiveMessages((prev) => [
                ...prev,
                {
                  id: msgId,
                  role: 'assistant',
                  provider: 'browser-edge',
                  model: webEdgeSnap.loadedLabel || 'Gemma WebGPU',
                  content: partial,
                  createdAt,
                },
              ]);
            } else {
              updateActiveMessages((prev) =>
                prev.map((m) => (m.id === msgId ? { ...m, content: partial } : m))
              );
            }
          },
        });

        const artifact: LocalArtifact | undefined =
          edgeRes.reply.length > 260 && /^#+\s|\n-\s|\n\d\.\s/m.test(edgeRes.reply)
            ? {
                id: `we-art-${Date.now()}`,
                title: prompt.slice(0, 38) || 'On-Device Reply',
                kind: chosenMode === 'quiz' ? 'quiz' : chosenMode === 'coach' ? 'plan' : 'notes',
                markdown: edgeRes.reply,
              }
            : undefined;

        if (!placeholderAdded) {
          updateActiveMessages((prev) => [
            ...prev,
            {
              id: msgId,
              role: 'assistant',
              provider: 'browser-edge',
              model: edgeRes.modelUsed,
              content: edgeRes.reply,
              artifact,
              createdAt,
            },
          ]);
        } else {
          updateActiveMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? { ...m, content: edgeRes.reply, model: edgeRes.modelUsed, artifact }
                : m
            )
          );
        }

        if (artifact) {
          setActiveArtifact(artifact);
          setArtifactView('preview');
        }
        return;
      }

      if (chosenProvider === 'openjarvis') {
        const scopedCtx = buildScopedContext();
        const modeNote: Record<AssistantMode, string> = {
          general: 'Be calm, structured, and practical.',
          coach: 'Act as a sharp focus coach; output a clear 3-block plan in Markdown.',
          quiz: 'Ask active-recall questions with concise check-answers.',
          simple: 'Explain in plain everyday language with zero jargon.',
        };
        const sysPrompt = [
          `You are OpenJarvis connected inside ${ws.appName}.`,
          modeNote[chosenMode],
          `Use clean Markdown headings and bullet lists when helpful.`,
          `Attached context JSON: ${JSON.stringify(scopedCtx).slice(0, 8000)}`,
        ].join('\n\n');

        const ojRes = await sendOpenJarvisChat({
          baseUrl: ojConfig.baseUrl,
          model: ojConfig.model,
          systemPrompt: sysPrompt,
          messages: [
            ...historySnapshot.slice(-8).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            { role: 'user', content: prompt },
          ],
          signal: controller.signal,
        });

        const artifact: LocalArtifact | undefined =
          ojRes.reply.length > 260 && /^#+\s|\n-\s|\n\d\.\s/m.test(ojRes.reply)
            ? {
                id: `oj-art-${Date.now()}`,
                title: prompt.slice(0, 38) || 'OpenJarvis Output',
                kind: chosenMode === 'quiz' ? 'quiz' : chosenMode === 'coach' ? 'plan' : 'notes',
                markdown: ojRes.reply,
              }
            : undefined;

        updateActiveMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            provider: 'openjarvis',
            model: ojRes.modelUsed,
            content: ojRes.reply,
            artifact,
            createdAt: new Date().toISOString(),
          },
        ]);
        if (artifact) {
          setActiveArtifact(artifact);
          setArtifactView('preview');
        }
        return;
      }

      // Fallback safety: run instant Local Coach when no remote/local server matched
      const fallbackRes = runLocalCoach({
        prompt,
        mode: chosenMode,
        state,
        selectedDate,
        localNotes: ctxFlags.notes ? loadLocalCustomNotes() : [],
      });
      updateActiveMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          provider: 'local-coach',
          content: fallbackRes.reply,
          actions: fallbackRes.actions,
          artifact: fallbackRes.artifact,
          createdAt: new Date().toISOString(),
        },
      ]);
      if (fallbackRes.artifact) {
        setActiveArtifact(fallbackRes.artifact);
        setArtifactView('preview');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast('Response stopped.', 'info');
        return;
      }
      updateActiveMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          provider: chosenProvider,
          content: err instanceof Error ? err.message : 'Something went wrong.',
          error: true,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setChatBusy(false);
    }
  };

  useEffect(() => {
    if (briefingSignal > 0 && briefingSignal !== lastBriefingRef.current) {
      lastBriefingRef.current = briefingSignal;
      onBriefingConsumed?.();
      setAssistantMode('coach');
      void sendMessage(
        'Give me a calm Daily Briefing for today based on my pending roadmap, open errors, upcoming tests, and saved YouTube videos. Organize it into Block 1, Block 2, and Block 3 priorities plus 1 quick win.',
        'coach'
      );
    }
  }, [briefingSignal, onBriefingConsumed]);

  const handleVoiceToggle = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop();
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
      showToast('Microphone capture failed. Check browser permissions.', 'warning');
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
        showToast('Preview Only is ON. Turn it off to apply changes.', 'info');
        return;
      }
      applyProposedAction(action);
    }
    updateActiveMessages((prev) =>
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

  const handleBulkDecision = (msgId: string, decision: 'apply' | 'dismiss') => {
    if (decision === 'apply' && dryRun) {
      showToast('Preview Only is ON. Turn it off to apply changes.', 'info');
      return;
    }
    const target = messages.find((m) => m.id === msgId);
    const pending = (target?.actions ?? []).filter((a) => a.status === 'pending');
    if (pending.length === 0) return;
    if (decision === 'apply') pending.forEach((act) => applyProposedAction(act));
    updateActiveMessages((prev) =>
      prev.map((m) =>
        m.id !== msgId
          ? m
          : {
              ...m,
              actions: (m.actions ?? []).map((a) =>
                a.status === 'pending'
                  ? { ...a, status: decision === 'apply' ? 'applied' : 'dismissed' }
                  : a
              ),
            }
      )
    );
  };

  const handleExportChat = () => {
    const md = [
      `# ${ws.appName} — ${activeThread?.title || 'AI Notes'} (${selectedDate})`,
      '',
      ...messages.map((m) => `### ${m.role === 'user' ? 'You' : 'AI'}\n${m.content}\n`),
    ].join('\n');
    downloadTextFile(`ai-thread-${selectedDate}.md`, md, 'text/markdown');
    showToast('Exported conversation as Markdown.', 'success');
  };

  const localNoteCount = loadLocalCustomNotes().length;


  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Rail: Clean Minimal Sidebar (compact collapsible drawer on mobile) */}
      <aside className="lg:col-span-3 space-y-3">
        <div className="pr-panel p-3.5 space-y-3 sm:p-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewThread}
              className="pr-pill flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink transition-opacity hover:opacity-90 cursor-pointer"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setShowThreadsDrawer((v) => !v)}
              aria-expanded={showThreadsDrawer}
              className="pr-pill lg:hidden inline-flex min-h-[38px] items-center border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
            >
              {showThreadsDrawer ? 'Hide' : `Menu (${threads.length})`}
            </button>
          </div>

          <div className={`${showThreadsDrawer ? 'block' : 'hidden'} lg:block space-y-4`}>
            {/* Advanced controls stay tucked away */}
            <details className="group border-t border-line pt-3">
              <summary className="cursor-pointer list-none text-xs font-semibold text-ink-secondary transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
                Engine &amp; context
                <span aria-hidden="true" className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
              </summary>
              <div className="mt-3 space-y-4">
            {/* Compact Engine Selector */}
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-ink">AI Engine</span>
                <select
                  value={provider}
                  onChange={(e) => handleSelectProvider(e.target.value as AiProviderId)}
                  className="pr-control min-h-[38px] w-full px-3 py-2 text-xs font-medium"
                >
                  {(['gemini', 'local-coach', 'browser-edge', 'openjarvis'] as AiProviderId[]).map((pid) => {
                    const meta = PROVIDER_META[pid];
                    const suffix =
                      pid === 'gemini'
                        ? ` · ${getGeminiStatusMeta(heliumStatus).shortLabel}`
                        : pid === 'browser-edge'
                          ? webEdgeSnap.status === 'ready'
                            ? ' · Ready'
                            : ' · Not loaded'
                          : ` · ${meta.badge}`;
                    return (
                      <option key={pid} value={pid} className="bg-surface text-ink">
                        {meta.label}
                        {suffix}
                      </option>
                    );
                  })}
                </select>
              </label>

              <p className="text-[11px] leading-relaxed text-ink-muted">
                {provider === 'gemini'
                  ? getGeminiStatusMeta(heliumStatus).detail
                  : PROVIDER_META[provider].hint}
              </p>

              {provider === 'gemini' && heliumStatus === 'needs-key' && onOpenOpenJarvis && (
                <button
                  type="button"
                  onClick={onOpenOpenJarvis}
                  className="pr-btn-radius min-h-[36px] w-full border border-boards/40 bg-boards-soft/65 px-3 py-1.5 text-xs font-semibold text-boards hover:bg-boards-soft cursor-pointer"
                >
                  Add Gemini API key →
                </button>
              )}

              {provider === 'browser-edge' && webEdgeSnap.status !== 'ready' && onOpenOpenJarvis && (
                <button
                  type="button"
                  onClick={onOpenOpenJarvis}
                  className="pr-btn-radius min-h-[36px] w-full border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                >
                  Load on-device model →
                </button>
              )}

              {provider === 'openjarvis' && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span className="truncate font-mono">{ojConfig.model || 'auto model'}</span>
                  {onOpenOpenJarvis && (
                    <button
                      type="button"
                      onClick={onOpenOpenJarvis}
                      className="font-medium text-ink underline-offset-2 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Configure →
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Workspace Context Toggles */}
            <div className="space-y-2 border-t border-line/70 pt-3">
              <p className="text-xs font-semibold text-ink">Include context</p>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                {[
                  { key: 'roadmap', label: `Roadmap (${state.chapters.filter((c) => c.status !== 'Done').length})` },
                  { key: 'errors', label: `Reviews (${state.errorLog.filter((e) => e.status === 'Revisit').length})` },
                  { key: 'youtube', label: `YouTube (${youtubeSources.length})` },
                  { key: 'notes', label: `Notes (${localNoteCount})` },
                ].map((item) => {
                  const k = item.key as keyof typeof ctxFlags;
                  const on = ctxFlags[k];
                  return (
                    <label
                      key={k}
                      className={`flex min-h-[32px] items-center gap-2 rounded-lg px-1.5 py-1 text-[11px] font-medium cursor-pointer transition-colors hover:bg-surface-muted/60 ${
                        on ? 'text-ink' : 'text-ink-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setCtxFlags((prev) => ({ ...prev, [k]: !prev[k] }))}
                        className="h-3.5 w-3.5 shrink-0 accent-primary"
                      />
                      <span className="truncate">{item.label}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {provider === 'gemini'
                  ? 'Only the context you enable above is sent to Gemini. Everything else stays in this browser.'
                  : 'The selected local engine answers on this device, so your context never leaves it.'}{' '}
                Changes always wait for your confirmation.
              </p>
            </div>
              </div>
            </details>

            {/* Thread List */}
            <div className="space-y-1.5 border-t border-line pt-3">
              <p className="text-xs font-semibold text-ink">
                Chats ({threads.length})
              </p>
              <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                {threads.map((t) => {
                  const isActive = t.id === activeThread?.id;
                  return (
                    <div
                      key={t.id}
                      className={`group flex items-center justify-between gap-1 rounded-[var(--radius-control)] border px-2.5 py-2 text-xs transition-colors ${
                        isActive
                          ? 'border-line-strong bg-surface-muted text-ink font-semibold'
                          : 'border-transparent hover:bg-surface-muted/60 text-ink-secondary'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveThreadId(t.id);
                          setShowThreadsDrawer(false);
                        }}
                        className="min-w-0 flex-1 truncate text-left cursor-pointer"
                      >
                        {t.title}
                      </button>
                      {threads.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteThread(t.id)}
                          aria-label={`Delete ${t.title}`}
                          data-compact-target
                          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-muted opacity-60 hover:bg-surface hover:text-alert hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        </div>
      </aside>

      {/* Center: Conversation Stage */}
      <div
        className={`pr-short-panel pr-panel flex min-h-[min(620px,calc(100dvh-180px))] flex-col p-4 sm:min-h-[580px] sm:p-6 ${
          activeArtifact ? 'lg:col-span-5' : 'lg:col-span-9'
        }`}
      >
        {/* Top toolbar: unified mode segmented control + quiet action controls */}
        <div className="space-y-2.5 border-b border-line/70 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="pr-scroll-x pr-segmented inline-flex max-w-full items-center gap-0.5 rounded-full p-1">
              {ASSISTANT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={m.hint}
                  onClick={() => setAssistantMode(m.id)}
                  className={`pr-pill shrink-0 min-h-[32px] whitespace-nowrap px-3.5 py-1 text-xs transition-all cursor-pointer ${
                    assistantMode === m.id
                      ? 'bg-surface text-ink font-semibold shadow-sm'
                      : 'text-ink-secondary font-medium hover:text-ink'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setDryRun((v) => !v)}
                title={dryRun ? 'Changes are only previewed' : 'AI asks before making changes'}
                className={`pr-pill inline-flex min-h-[32px] items-center gap-1.5 px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  dryRun
                    ? 'bg-boards-soft text-boards'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{dryRun ? 'Preview' : 'Ask first'}</span>
              </button>

              {messages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportChat}
                    title="Export conversation as Markdown"
                    aria-label="Export conversation"
                    className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNewThread}
                    title="Start a fresh chat"
                    aria-label="Start a fresh chat"
                    className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">New</span>
                  </button>
                </>
              )}

              {activeArtifact && (
                <button
                  type="button"
                  onClick={() => setActiveArtifact(null)}
                  title="Close saved sheet panel"
                  aria-label="Close saved sheet panel"
                  className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Quiet live context strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
              <strong className="font-medium text-ink-secondary">{PROVIDER_META[provider].label}</strong>
              <span aria-hidden="true">·</span>
              <span>{PROVIDER_META[provider].badge}</span>
              {(ctxFlags.roadmap && state.chapters.length > 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{state.chapters.length} topics</span>
                </>
              )}
              {(ctxFlags.youtube && youtubeSources.length > 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{youtubeSources.length} videos</span>
                </>
              )}
              {(ctxFlags.notes && localNoteCount > 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{localNoteCount} notes</span>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                if (onOpenOpenJarvis && window.innerWidth >= 1024) {
                  onOpenOpenJarvis();
                } else {
                  setShowThreadsDrawer(true);
                }
              }}
              className="font-medium text-ink-secondary underline-offset-4 hover:text-ink hover:underline cursor-pointer whitespace-nowrap"
            >
              Switch engine
            </button>
          </div>
        </div>

        {/* Messages */}
        <div aria-label="Conversation" className="min-h-[220px] flex-1 space-y-5 overflow-y-auto py-5 pr-1 max-h-[52dvh] pr-scroll-subtle pr-short-scroll sm:max-h-[540px]">
          {messages.length === 1 && (
            <div className="flex flex-col justify-center gap-6 py-6 sm:py-10">
              <div className="mx-auto max-w-md space-y-2 text-center">
                <h2 className="pr-heading text-xl font-bold tracking-[-0.025em] text-ink sm:text-2xl">
                  {state.settings.studentName &&
                  state.settings.studentName !== 'Independent Learner'
                    ? `Hi ${state.settings.studentName.split(' ')[0]} — what shall we do first?`
                    : 'What shall we do first?'}
                </h2>
                <p className="text-sm leading-relaxed text-ink-secondary">
                  Next up: <strong className="font-medium text-ink">{contextSummary.action.title}</strong>
                  {contextSummary.dueReviews > 0
                    ? ` · ${contextSummary.dueReviews} review${contextSummary.dueReviews === 1 ? '' : 's'} due`
                    : ''}
                  {contextSummary.openErrors > 0
                    ? ` · ${contextSummary.openErrors} open mistake${contextSummary.openErrors === 1 ? '' : 's'}`
                    : ''}
                  . Pick a workflow or just ask.
                </p>
              </div>

              <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  {
                    title: 'Plan today',
                    sub: contextSummary.action.title,
                    prompt: contextSummary.action.assistantPrompt,
                    mode: 'coach' as AssistantMode,
                  },
                  {
                    title: 'Catch me up',
                    sub: 'Where you stand and what matters now',
                    prompt: 'Catch me up: where am I, am I on pace, and what is the single most useful thing to do next?',
                    mode: 'coach' as AssistantMode,
                  },
                  {
                    title: 'Review my mistakes',
                    sub:
                      contextSummary.openErrors > 0
                        ? `${contextSummary.openErrors} open · spaced review`
                        : 'Turn errors into lasting fixes',
                    prompt: 'Review my open mistakes with me one at a time. Quiz me on the takeaway before revealing it.',
                    mode: 'quiz' as AssistantMode,
                  },
                  {
                    title: 'Quiz me',
                    sub: `Quick recall practice on ${subjects[0]}`,
                    prompt: `Quiz me on my weakest pending topics in ${subjects[0]}, one question at a time.`,
                    mode: 'quiz' as AssistantMode,
                  },
                  {
                    title: 'Rebalance missed work',
                    sub: 'Move slipped tasks without overload',
                    prompt: 'I missed some planned work. Help me rebalance it into my off days without overloading any single day.',
                    mode: 'coach' as AssistantMode,
                  },
                  {
                    title: 'Explain a topic',
                    sub: `Plain-language help with ${subjects[0]}`,
                    prompt: `Explain the hardest idea in ${subjects[0]} simply, with one example and a quick check question.`,
                    mode: 'simple' as AssistantMode,
                  },
                ].map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    onClick={() => {
                      setAssistantMode(card.mode);
                      void sendMessage(card.prompt, card.mode);
                    }}
                    className="group flex items-start justify-between gap-3 rounded-2xl bg-surface-muted/55 px-4 py-4 text-left transition-all hover:bg-surface-muted cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-ink">{card.title}</p>
                      <p className="mt-0.5 text-xs leading-snug text-ink-muted">{card.sub}</p>
                    </div>
                    <ArrowRight
                      className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.length > 1 && messages.filter((m) => m.id !== 'welcome').map((msg, idx, list) => {
            const pendingActions = (msg.actions ?? []).filter((a) => a.status === 'pending');
            const isLast = idx === list.length - 1;
            const provBadge =
              msg.role === 'assistant' && msg.provider
                ? msg.provider === 'gemini'
                  ? `Personal Assistant${msg.model && msg.model !== 'gemini-helium' ? ` · ${msg.model}` : ''}`
                  : msg.provider === 'browser-edge'
                    ? `On-Device AI${msg.model ? ` · ${msg.model}` : ''}`
                    : msg.provider === 'openjarvis'
                      ? `Local Server${msg.model ? ` · ${msg.model}` : ''}`
                      : 'Local Coach'
                : null;

            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-primary-soft text-ink'
                      : msg.error
                        ? 'border border-alert/35 bg-alert-soft text-alert'
                        : 'bg-surface-muted/50 text-ink'
                  }`}
                >
                  {provBadge && (
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
                      {msg.provider === 'openjarvis' || msg.provider === 'browser-edge' ? (
                        <Cpu className="h-3 w-3 text-primary" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
                      )}
                      <span>{provBadge}</span>
                    </div>
                  )}

                  {msg.role === 'assistant' && !msg.error ? (
                    <SimpleMarkdown content={msg.content} />
                  ) : (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  )}

                  {msg.error && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {isLast && lastPrompt && (
                        <button
                          type="button"
                          onClick={() => void sendMessage(lastPrompt, assistantMode, true)}
                          className="pr-btn-radius inline-flex items-center gap-1 border border-alert/40 bg-surface px-2.5 py-1 text-[11px] font-semibold text-alert cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry
                        </button>
                      )}
                      {msg.provider !== 'local-coach' && lastPrompt && (
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectProvider('local-coach');
                            void sendMessage(lastPrompt, assistantMode, true, 'local-coach');
                          }}
                          className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-ink cursor-pointer"
                        >
                          Use Local Coach
                        </button>
                      )}
                      {(msg.provider === 'browser-edge' || msg.provider === 'openjarvis') && onOpenOpenJarvis && (
                        <button
                          type="button"
                          onClick={onOpenOpenJarvis}
                          className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink cursor-pointer"
                        >
                          {msg.provider === 'browser-edge' ? 'Load on-device model' : 'Local AI Settings'}
                        </button>
                      )}
                    </div>
                  )}

                  {msg.artifact && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveArtifact(msg.artifact!);
                        setArtifactView('preview');
                      }}
                      className="mt-3 flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border border-primary/40 bg-primary-soft/40 px-3 py-2 text-left text-xs hover:border-primary cursor-pointer transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate font-semibold text-ink">
                          {msg.artifact.title}
                        </span>
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                        Open <PanelRightOpen className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </button>
                  )}

                  {msg.actions && msg.actions.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-line pt-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-ink-muted">
                          {dryRun
                            ? 'Previewed actions (Preview Only active)'
                            : 'Confirm before applying'}
                        </p>
                        {canUndoHelium &&
                          (msg.actions ?? []).some((a) => a.status === 'applied') && (
                            <button
                              type="button"
                              onClick={() => undoLastHeliumRun()}
                              className="text-[11px] font-medium text-ink-secondary underline-offset-4 hover:text-ink hover:underline cursor-pointer"
                            >
                              Undo applied changes
                            </button>
                          )}
                        {pendingActions.length > 1 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleBulkDecision(msg.id, 'apply')}
                              className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                            >
                              <CheckCheck className="h-3 w-3" /> Confirm all ({pendingActions.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBulkDecision(msg.id, 'dismiss')}
                              className="text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                            >
                              Skip all
                            </button>
                          </div>
                        )}
                      </div>
                      {msg.actions.map((act) => {
                        const dest = getActionDestination(act.name);
                        return (
                          <div
                            key={act.id}
                            className="pr-control flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-ink">{act.summary}</span>
                            {act.status === 'applied' ? (
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-recovery font-medium">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Applied
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setActiveTab(dest.tab)}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                                >
                                  {dest.label} <ArrowRight className="h-3 w-3" />
                                </button>
                              </div>
                            ) : act.status === 'dismissed' ? (
                              <span className="text-ink-muted">Skipped</span>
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
                        );
                      })}
                    </div>
                  )}

                  {msg.role === 'assistant' && !msg.error && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-1.5 text-[11px] text-ink-muted">
                      <div className="flex flex-wrap gap-2">
                        {(msg.sources ?? []).map((src) => {
                          let validHref: string | null = null;
                          try {
                            const parsed = new URL(src.url);
                            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                              validHref = parsed.toString();
                            }
                          } catch {
                            validHref = null;
                          }
                          if (!validHref) return null;
                          return (
                            <a
                              key={validHref}
                              href={validHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>{src.title || 'Source'}</span>
                            </a>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-3">
                        {isLast && lastPrompt && !chatBusy && (
                          <button
                            type="button"
                            onClick={() => void sendMessage(lastPrompt, assistantMode, true)}
                            className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Regenerate</span>
                          </button>
                        )}
                        {ttsSupported && (
                          <button
                            type="button"
                            onClick={() => {
                              if (speakingMsgId === msg.id) {
                                stopLocalSpeech();
                                setSpeakingMsgId(null);
                              } else {
                                setSpeakingMsgId(msg.id);
                                const ok = speakLocalText(msg.content, {
                                  onEnd: () => setSpeakingMsgId((cur) => (cur === msg.id ? null : cur)),
                                });
                                if (!ok) setSpeakingMsgId(null);
                              }
                            }}
                            aria-label={speakingMsgId === msg.id ? 'Stop speaking' : 'Read aloud'}
                            className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                          >
                            {speakingMsgId === msg.id ? (
                              <>
                                <VolumeX className="h-3 w-3 text-primary" aria-hidden="true" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" aria-hidden="true" />
                                <span>Read</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void copyText(`msg-${msg.id}`, msg.content, 'Reply copied.')}
                          className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>{copiedKey === `msg-${msg.id}` ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {messages.length > 1 && !chatBusy && messages[messages.length - 1]?.role === 'assistant' && !messages[messages.length - 1]?.error && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {[
                { label: 'Make it shorter', prompt: 'Summarize your last answer into 3 short bullets.' },
                { label: 'Turn into a checklist', prompt: 'Turn that into a clear step-by-step checklist I can finish today.' },
                { label: 'Quiz me next', prompt: `Quiz me on ${subjects[0]} based on what we just covered.` },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => void sendMessage(chip.prompt, assistantMode)}
                  className="pr-pill min-h-[32px] border border-line bg-surface px-3 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {chatBusy && (
            <div role="status" aria-live="polite" className="flex items-center gap-2 px-1 text-xs text-ink-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>
                {provider === 'gemini'
                  ? 'Your Personal Assistant is thinking…'
                  : provider === 'browser-edge'
                    ? 'Generating on this device…'
                    : provider === 'openjarvis'
                      ? 'Waiting for local server…'
                      : 'Thinking…'}
              </span>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="mt-auto space-y-2 border-t border-line pt-3"
        >
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={handleVoiceToggle}
              aria-label={listening ? 'Stop voice capture' : 'Start voice input'}
              title={listening ? 'Stop listening' : 'Speak'}
              className={`pr-btn-radius inline-flex h-11 w-11 shrink-0 items-center justify-center border transition-colors cursor-pointer ${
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
                if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={
                listening
                  ? 'Listening… speak clearly'
                  : provider === 'gemini'
                    ? 'Ask your Personal Assistant anything — plan today, review mistakes, log a session…'
                    : provider === 'local-coach'
                      ? 'Try: "Plan today", "Quiz me on weak topics", or "Log 60m session"'
                      : 'Ask anything… Shift+Enter for new line'
              }
              aria-label="Message your Personal Assistant"
              className="pr-control min-h-[48px] min-w-0 flex-1 resize-none px-3.5 py-2.5 text-sm"
            />

            {chatBusy ? (
              <button
                type="button"
                onClick={stopGeneration}
                className="pr-btn-radius inline-flex h-11 shrink-0 items-center gap-1.5 border border-alert bg-alert-soft px-3.5 text-xs font-semibold text-alert cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!chatInput.trim()}
                className="pr-btn-radius inline-flex h-11 shrink-0 items-center gap-1.5 border border-primary bg-primary px-4 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              Using <strong className="font-medium text-ink-secondary">{PROVIDER_META[provider].label}</strong> ·{' '}
              {PROVIDER_META[provider].badge}
            </span>
            <span className="flex items-center gap-3">
              {onOpenNotebookLM && (
                <button
                  type="button"
                  onClick={onOpenNotebookLM}
                  className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                >
                  <BookOpen className="h-3 w-3" aria-hidden="true" /> Notes Studio
                </button>
              )}
              <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line · Ctrl/Cmd + J quick ask</span>
            </span>
          </div>
        </form>
      </div>

      {/* Right Rail: Claude-style Artifact Inspector Drawer */}
      {activeArtifact && (
        <aside className="pr-short-panel pr-panel flex min-h-[320px] max-h-[72dvh] flex-col p-4 lg:min-h-[420px] lg:max-h-[640px] lg:col-span-4 pr-artifact-enter">
          <div className="flex items-start justify-between gap-2 border-b border-line pb-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-ink-muted capitalize">
                Saved {activeArtifact.kind}
              </p>
              <h3 className="truncate text-sm font-bold text-ink">{activeArtifact.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveArtifact(null)}
              aria-label="Close artifact preview"
              className="pr-btn-radius inline-flex h-7 w-7 shrink-0 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setArtifactView('preview')}
                className={`pr-pill border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                  artifactView === 'preview'
                    ? 'border-primary bg-primary text-primary-ink'
                    : 'border-line bg-canvas text-ink-secondary'
                }`}
              >
                Preview
              </button>
              <button
                type="button"
                onClick={() => setArtifactView('raw')}
                className={`pr-pill inline-flex items-center gap-1 border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                  artifactView === 'raw'
                    ? 'border-primary bg-primary text-primary-ink'
                    : 'border-line bg-canvas text-ink-secondary'
                }`}
              >
                <FileCode2 className="h-3 w-3" /> Markdown
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void copyText('art-copy', activeArtifact.markdown, 'Artifact copied.')
                }
                className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer"
              >
                <Copy className="h-3 w-3" />
                {copiedKey === 'art-copy' ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const slug = activeArtifact.title
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '') || 'artifact';
                  downloadTextFile(`${slug}.md`, activeArtifact.markdown, 'text/markdown');
                  showToast('Saved sheet downloaded.', 'success');
                }}
                className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer"
              >
                <Download className="h-3 w-3" /> .md
              </button>
            </div>
          </div>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-card bg-canvas p-3.5 pr-scroll-subtle">
            {artifactView === 'preview' ? (
              <SimpleMarkdown content={activeArtifact.markdown} className="text-xs leading-relaxed" />
            ) : (
              <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-ink-secondary">
                {activeArtifact.markdown}
              </pre>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
