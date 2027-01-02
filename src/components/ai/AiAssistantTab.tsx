import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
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
  sanitizeAiCitations,
  sendGeminiHeliumChat,
} from '../../utils/geminiHelium';
import { describeAiActionDetail } from '../../utils/aiActionGuard';
import {
  ASSISTANT_SCOPE_COPY,
  groupProposedActions,
} from '../../utils/assistantContext';
import { scopeAiContext } from '../../utils/privacy';
import { getPrivacyPrefs, updatePrivacyPrefs } from '../../utils/privacyCrypto';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { getNextBestAction } from '../../utils/nextAction';
import {
  copyTextWithFallback,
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
    applyProposedActionsBatch,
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
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedSummaryRef = useRef<HTMLElement | null>(null);

  const [provider, setProvider] = useState<AiProviderId>(() => loadOpenJarvisConfig().provider);
  const [ojConfig, setOjConfig] = useState(() => loadOpenJarvisConfig());
  const [webEdgeSnap, setWebEdgeSnap] = useState(() => getWebEdgeSnapshot());
  const [heliumStatus, setHeliumStatus] = useState(() => getGeminiHeliumStatus());

  useEffect(() => {
    return subscribeWebEdge(() => setWebEdgeSnap(getWebEdgeSnapshot()));
  }, []);

  const [assistantMode, setAssistantMode] = useState<AssistantMode>('general');
  const [dryRun, setDryRun] = useState(false);
  const [ctxFlags, setCtxFlags] = useState(() => getPrivacyPrefs().aiContextFlags);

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
  // The workflow cards below already say what the welcome bubble says, so
  // don't render both on an empty chat.
  const visibleMessages =
    messages.length <= 1 && messages[0]?.id === 'welcome' ? [] : messages;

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
      if (!(await copyTextWithFallback(text))) throw new Error("copy failed");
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
    return scopeAiContext(
      compactContext as unknown as Record<string, unknown>,
      ctxFlags,
      localNotes.map((n) => ({ t: n.title, s: n.subject, c: n.content }))
    );
  };

  const sendMessage = async (
    overrideText?: string,
    forceMode?: AssistantMode,
    isRetry = false,
    forceProvider?: AiProviderId,
    displayLabel?: string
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
      content: displayLabel?.trim() || prompt,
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
                title: (displayLabel?.trim() || prompt).slice(0, 38) || GEMINI_HELIUM_LABEL,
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
            ? `Answered privately with Local Coach — Server AI is the default when configured, or optionally add your own Gemini key in Assistant → Setup for deeper reasoning.\n\n${localRes.reply}`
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
      const outcome = applyProposedActionsBatch([action]);
      if (!outcome.appliedIds.includes(action.id)) {
        showToast('That change could not be applied. Nothing was changed.', 'warning');
        return;
      }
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
    const appliedIds =
      decision === 'apply'
        ? new Set(applyProposedActionsBatch(pending).appliedIds)
        : new Set<string>();
    updateActiveMessages((prev) =>
      prev.map((m) =>
        m.id !== msgId
          ? m
          : {
              ...m,
              actions: (m.actions ?? []).map((a) =>
                a.status !== 'pending'
                  ? a
                  : decision === 'dismiss'
                    ? { ...a, status: 'dismissed' as const }
                    : appliedIds.has(a.id)
                      ? { ...a, status: 'applied' as const }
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
      <aside className="order-2 space-y-3 lg:order-none lg:col-span-3">
        <div className="pr-panel p-3.5 space-y-3 sm:p-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewThread}
              className="pr-pill hidden flex-1 items-center justify-center gap-1.5 bg-primary lg:inline-flex min-h-[44px] px-3.5 py-2 text-xs font-semibold text-primary-ink transition-opacity hover:opacity-90 cursor-pointer"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setShowThreadsDrawer((v) => !v)}
              aria-expanded={showThreadsDrawer}
              className="pr-pill inline-flex min-h-[44px] flex-1 items-center justify-center border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer lg:hidden"
            >
              {showThreadsDrawer ? 'Hide chats & advanced' : 'Chats & advanced'}
            </button>
          </div>

          <div className={`${showThreadsDrawer ? 'block' : 'hidden'} lg:block space-y-4`}>
            {/* Advanced controls stay tucked away */}
            <details open={advancedOpen} onToggle={(e) => setAdvancedOpen((e.target as HTMLDetailsElement).open)} className="group border-t border-line pt-3">
              <summary ref={advancedSummaryRef as React.RefObject<HTMLElement>} tabIndex={-1} className="flex min-h-[44px] cursor-pointer list-none items-center text-sm font-semibold text-ink-secondary outline-none transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
                Advanced · API, engine, context &amp; privacy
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
                  className="pr-control min-h-[44px] w-full px-3 py-2 text-sm font-medium"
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
                  className="pr-btn-radius min-h-[44px] w-full border border-boards/40 bg-boards-soft/65 px-3 py-1.5 text-xs font-semibold text-boards hover:bg-boards-soft cursor-pointer"
                >
                  Add Gemini API key →
                </button>
              )}

              {provider === 'browser-edge' && webEdgeSnap.status !== 'ready' && onOpenOpenJarvis && (
                <button
                  type="button"
                  onClick={onOpenOpenJarvis}
                  className="pr-btn-radius min-h-[44px] w-full border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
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
                      className="inline-flex min-h-[44px] items-center px-2 font-medium text-ink underline-offset-2 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Configure →
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-line/70 pt-3">
              <p className="text-xs font-semibold text-ink">Reply style</p>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Reply style">
                {ASSISTANT_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={m.hint}
                    aria-pressed={assistantMode === m.id}
                    onClick={() => setAssistantMode(m.id)}
                    className={`pr-pill min-h-[44px] px-3 py-2 text-xs transition-colors cursor-pointer ${
                      assistantMode === m.id
                        ? 'bg-primary font-semibold text-primary-ink'
                        : 'border border-line bg-surface font-medium text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {ASSISTANT_MODES.find((m) => m.id === assistantMode)?.hint}. Most people can leave this on General.
              </p>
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
                      className={`flex min-h-[44px] items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium cursor-pointer transition-colors hover:bg-surface-muted/60 ${
                        on ? 'text-ink' : 'text-ink-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const next = { ...ctxFlags, [k]: !ctxFlags[k] };
                          setCtxFlags(next);
                          updatePrivacyPrefs({ aiContextFlags: next });
                        }}
                        className="h-3.5 w-3.5 shrink-0 accent-primary"
                      />
                      <span className="truncate">{item.label}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                {provider === 'gemini'
                  ? 'Cloud AI gets your message, recent chat, today’s core summary, and only the categories enabled above. Notes, mistakes, and videos are off by default; credential-shaped text is redacted.'
                  : provider === 'openjarvis'
                    ? 'Your configured local server receives the same minimized context. Only connect to a server you run.'
                    : 'The selected on-device engine answers here, so this context does not leave the device.'}{' '}
              </p>
              <details className="rounded-xl bg-surface-muted/45 p-3">
                <summary className="min-h-[44px] cursor-pointer text-xs font-semibold text-ink">
                  Preview context sent with your next message
                </summary>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                  Destination:{' '}
                  {provider === 'gemini'
                    ? 'Google Gemini through the app server or your browser key'
                    : provider === 'openjarvis'
                      ? 'the local server you configured'
                      : 'this device only'}
                  . Recent chat history is also included and credential-shaped text is redacted.
                </p>
                <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface p-2 font-mono text-[10px] leading-relaxed text-ink-secondary">
                  {JSON.stringify(buildScopedContext(), null, 2)}
                </pre>
              </details>
              <p className="border-t border-line/70 pt-3 text-[11px] leading-relaxed text-ink-muted">
                Linked AI is separate: external agents connect only through
                MCP in Agent Access, with scoped permission and approval.
                They are not controlled from this built-in Assistant.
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
                      className={`group flex min-h-[44px] items-center justify-between gap-1 rounded-[var(--radius-control)] border px-2.5 py-1 text-sm transition-colors ${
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
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface hover:text-alert cursor-pointer"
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
        className={`pr-ios-assistant-stage pr-assistant-stage pr-short-panel pr-panel order-1 flex min-h-[min(620px,calc(100dvh-180px))] min-w-0 flex-col p-4 sm:min-h-[580px] sm:p-6 lg:order-none ${
          activeArtifact ? 'lg:col-span-5' : 'lg:col-span-9'
        }`}
      >
        {/* Simple toolbar: trust control only; style/engine live in Advanced */}
        <div className="shrink-0 space-y-2.5 border-b border-line/70 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Ask your Personal Assistant</p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {dryRun ? 'Preview only — nothing will be applied.' : ASSISTANT_SCOPE_COPY}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <div className="pr-segmented inline-flex rounded-full p-1" role="group" aria-label="Assistant change approval">
                <button
                  type="button"
                  aria-pressed={!dryRun}
                  onClick={() => setDryRun(false)}
                  title="Every change waits for your confirmation"
                  className={`pr-pill inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 text-sm whitespace-nowrap transition-colors cursor-pointer ${
                    !dryRun ? 'bg-surface font-semibold text-ink shadow-sm' : 'font-medium text-ink-secondary hover:text-ink'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Ask first
                </button>
                <button
                  type="button"
                  aria-pressed={dryRun}
                  onClick={() => setDryRun(true)}
                  title="Suggested changes cannot be applied"
                  className={`pr-pill inline-flex min-h-[44px] items-center px-3.5 py-2 text-sm whitespace-nowrap transition-colors cursor-pointer ${
                    dryRun ? 'bg-surface font-semibold text-ink shadow-sm' : 'font-medium text-ink-secondary hover:text-ink'
                  }`}
                >
                  Preview only
                </button>
              </div>

              {messages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportChat}
                    title="Export conversation as Markdown"
                    aria-label="Export conversation"
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-sm text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNewThread}
                    title="Start a fresh chat"
                    aria-label="Start a fresh chat"
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-sm text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer lg:hidden"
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
                  className="hidden lg:inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Engine + included context, in one quiet line */}
          <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-ink-muted">
            <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line</span>
          </div>
        </div>

        {messages.length <= 1 && !chatBusy && (
          <div className="pr-assistant-workflows grid shrink-0 gap-2 pt-4 sm:grid-cols-2" aria-label="Assistant workflows">
            {[
              {
                label: 'Plan my day',
                outcome: 'Outcome: a realistic day plan · effort stays yours',
                detail: `${contextSummary.tasksDoneToday}/${contextSummary.tasksToday} planned tasks done`,
                prompt:
                  'Plan my day around my visible targets and current commitments. Keep the plan realistic, preserve accountability, and preview any changes before applying them.',
                mode: 'coach' as AssistantMode,
              },
              {
                label: 'Help me start',
                outcome: 'Outcome: first step named · you do the block',
                detail: contextSummary.action.title,
                prompt: contextSummary.action.assistantPrompt,
                mode: 'general' as AssistantMode,
              },
              {
                label: 'Review mistakes',
                outcome: 'Outcome: mistakes turned into recall practice',
                detail:
                  contextSummary.dueReviews > 0
                    ? `${contextSummary.dueReviews} review${contextSummary.dueReviews === 1 ? '' : 's'} due`
                    : `${contextSummary.openErrors} open mistake${contextSummary.openErrors === 1 ? '' : 's'}`,
                prompt:
                  'Review my open mistakes and due spaced reviews. Quiz me one question at a time and preview any changes before applying them.',
                mode: 'quiz' as AssistantMode,
              },
              {
                label: 'Quiz me',
                outcome: 'Outcome: active recall, one question at a time',
                detail: `Active recall · ${subjects[0]}`,
                prompt: `Quiz me on ${subjects[0]} with short active-recall questions. Ask one question at a time and wait for my answer.`,
                mode: 'quiz' as AssistantMode,
              },
            ].map((workflow) => (
              <button
                key={workflow.label}
                type="button"
                onClick={() =>
                  void sendMessage(
                    workflow.prompt,
                    workflow.mode,
                    false,
                    undefined,
                    workflow.label
                  )
                }
                className="pr-card group flex min-h-[72px] items-center justify-between gap-3 bg-canvas p-3.5 text-left transition-colors hover:border-line-strong hover:bg-surface-muted/60 cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    {workflow.label}
                  </span>
                  <span className="mt-1 block truncate text-xs text-ink-muted">
                    {workflow.detail}
                  </span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    {workflow.outcome}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        )}

        <div
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label="Personal Assistant conversation"
          className="pr-assistant-log pr-scroll-subtle min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto pb-5 pr-1 pt-4"
        >
          {visibleMessages.map((message) => {
            if (message.role === 'user') {
              return (
                <div key={message.id} className="flex justify-end">
                  <div className="pr-ios-message-user max-w-[88%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm leading-relaxed text-primary-ink sm:max-w-[78%]">
                    {message.content}
                  </div>
                </div>
              );
            }

            const pendingActions = (message.actions ?? []).filter(
              (action) => !action.status || action.status === 'pending'
            );
            const providerLabel = message.provider
              ? PROVIDER_META[message.provider].label
              : 'Personal Assistant';
            const isSpeaking = speakingMsgId === message.id;
            const safeSources = sanitizeAiCitations(message.sources);

            return (
              <article
                key={message.id}
                className={`rounded-2xl p-3.5 sm:p-4 ${
                  message.error
                    ? 'border border-alert/30 bg-alert-soft/60'
                    : 'bg-surface-muted/55'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {providerLabel}
                      {message.model ? ` · ${message.model}` : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    {message.artifact && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveArtifact(message.artifact ?? null);
                          setArtifactView('preview');
                        }}
                        aria-label={`Open saved sheet: ${message.artifact.title}`}
                        title="Open saved sheet"
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
                      >
                        <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(`message-${message.id}`, message.content, 'Reply copied.')
                      }
                      aria-label="Copy reply"
                      title="Copy reply"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
                    >
                      {copiedKey === `message-${message.id}` ? (
                        <Check className="h-4 w-4 text-recovery" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                    {ttsSupported && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isSpeaking) {
                            stopLocalSpeech();
                            setSpeakingMsgId(null);
                            return;
                          }
                          setSpeakingMsgId(message.id);
                          const started = speakLocalText(message.content, {
                            onEnd: () =>
                              setSpeakingMsgId((current) =>
                                current === message.id ? null : current
                              ),
                          });
                          if (!started) setSpeakingMsgId(null);
                        }}
                        aria-label={isSpeaking ? 'Stop reading reply' : 'Read reply aloud'}
                        title={isSpeaking ? 'Stop reading' : 'Read aloud'}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
                      >
                        {isSpeaking ? (
                          <VolumeX className="h-4 w-4 text-primary" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </span>
                </div>

                <SimpleMarkdown
                  content={message.content}
                  className="mt-2 text-sm leading-relaxed text-ink"
                />

                {message.error && lastPrompt && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={chatBusy}
                      onClick={() =>
                        void sendMessage(lastPrompt, undefined, true)
                      }
                      className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-sm font-semibold text-ink disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      Retry
                    </button>
                    {message.provider !== 'local-coach' && (
                      <button
                        type="button"
                        disabled={chatBusy}
                        onClick={() =>
                          void sendMessage(
                            lastPrompt,
                            undefined,
                            true,
                            'local-coach'
                          )
                        }
                        className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary disabled:opacity-50 cursor-pointer"
                      >
                        Use Local Coach
                      </button>
                    )}
                  </div>
                )}

                {safeSources.length > 0 && (
                  <div className="mt-3 border-t border-line/70 pt-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      Sources
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {safeSources.map((source) => (
                        <li key={source.url}>
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 px-1 text-sm font-medium text-primary hover:underline"
                          >
                            <span className="truncate">{source.title || source.url}</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {message.actions && message.actions.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-line pt-3">
                    <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-surface-muted/95 py-1 backdrop-blur">
                      <p className="text-sm font-semibold text-ink" role="status">
                        Proposed changes ({pendingActions.length} waiting)
                      </p>
                      <span className="flex flex-wrap items-center gap-1">
                        {canUndoHelium &&
                          message.actions.some((action) => action.status === 'applied') && (
                            <button
                              type="button"
                              onClick={() => undoLastHeliumRun()}
                              className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-sm font-medium text-ink-secondary underline-offset-4 hover:text-ink hover:underline cursor-pointer"
                            >
                              <RotateCcw className="h-4 w-4" aria-hidden="true" />
                              Undo
                            </button>
                          )}
                        {pendingActions.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleBulkDecision(message.id, 'apply')}
                              className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-3.5 py-2 text-sm font-semibold text-primary-ink cursor-pointer"
                            >
                              <CheckCheck className="h-4 w-4" aria-hidden="true" />
                              Confirm all ({pendingActions.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBulkDecision(message.id, 'dismiss')}
                              className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary cursor-pointer"
                            >
                              Skip all
                            </button>
                          </>
                        )}
                      </span>
                    </div>

                    {groupProposedActions(message.actions).map(({ group, actions: groupActions }) => (
                      <div key={group} className="space-y-2">
                        <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          {group} · {groupActions.filter((a) => !a.status || a.status === 'pending').length} waiting
                        </p>
                        {groupActions.map((action) => {
                      const destination = getActionDestination(action.name);
                      const detail = describeAiActionDetail(
                        action.name,
                        action.args,
                        selectedDate
                      );
                      return (
                        <div
                          key={action.id}
                          className="pr-control flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium text-ink">{action.summary}</span>
                            {detail && (
                              <span className="mt-0.5 block break-words text-xs text-ink-muted">
                                Exact change: {detail}
                              </span>
                            )}
                          </span>
                          {action.status === 'applied' ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab(destination.tab)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 px-2 font-medium text-recovery cursor-pointer"
                            >
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              Applied · {destination.label}
                            </button>
                          ) : action.status === 'dismissed' ? (
                            <span className="px-2 text-ink-muted">Skipped</span>
                          ) : (
                            <span className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleActionDecision(message.id, action, 'apply')
                                }
                                className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1 border border-primary bg-primary px-3.5 py-2 text-sm font-semibold text-primary-ink cursor-pointer"
                              >
                                <Check className="h-4 w-4" aria-hidden="true" />
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleActionDecision(message.id, action, 'dismiss')
                                }
                                className="pr-btn-radius inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 py-2 text-sm text-ink-secondary cursor-pointer"
                              >
                                Skip
                              </button>
                            </span>
                          )}
                        </div>
                      );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}

          {chatBusy && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-2xl bg-surface-muted/45 px-3.5 py-2.5 text-sm text-ink-muted"
            >
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span className="flex-1">Your Personal Assistant is thinking…</span>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void sendMessage();
          }}
          className="pr-ios-composer pr-assistant-composer shrink-0 border-t border-line/70 bg-surface pb-[env(safe-area-inset-bottom)] pt-3"
        >
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={handleVoiceToggle}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
              aria-pressed={listening}
              title={listening ? 'Stop listening' : 'Speak to your Assistant'}
              className={`pr-btn-radius inline-flex h-12 w-12 shrink-0 items-center justify-center border cursor-pointer ${
                listening
                  ? 'border-alert bg-alert text-alert-ink'
                  : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
              }`}
            >
              {listening ? (
                <MicOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Mic className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <label className="min-w-0 flex-1">
              <span className="sr-only">Ask your Personal Assistant</span>
              <textarea
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    window.matchMedia('(pointer: fine)').matches
                  ) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
                rows={2}
                placeholder={
                  listening
                    ? 'Listening…'
                    : 'Ask anything, plan, log time, review mistakes, or quiz yourself…'
                }
                className="pr-control block max-h-36 min-h-12 w-full resize-none overflow-y-auto px-3.5 py-3 text-base leading-relaxed sm:text-sm"
              />
            </label>
            {chatBusy ? (
              <button
                type="button"
                onClick={stopGeneration}
                aria-label="Stop generating"
                className="pr-btn-radius inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-1 border border-line bg-surface px-3.5 text-sm font-semibold text-ink cursor-pointer"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!chatInput.trim()}
                aria-label="Send message"
                title={chatInput.trim() ? 'Send message' : 'Type a message to enable Send'}
                className={`pr-btn-radius inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-1 border px-3.5 text-sm font-semibold ${
                  chatInput.trim()
                    ? 'border-primary bg-primary text-primary-ink cursor-pointer'
                    : 'cursor-not-allowed border-line bg-surface-muted text-ink-muted shadow-none'
                }`}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
            {dryRun
              ? 'Preview only — suggested changes cannot be applied.'
              : 'Changes preview first. You confirm.'}{' '}
            Built-in Assistant setup and API key live in the Setup tab.
          </p>
        </form>
      </div>

      {/* Right Rail: Claude-style Artifact Inspector Drawer */}
      {activeArtifact && (
        <aside className="pr-ios-artifact-sheet pr-short-panel pr-panel order-3 flex min-h-[320px] max-h-[72dvh] flex-col p-4 lg:min-h-[420px] lg:max-h-[640px] lg:col-span-4 pr-artifact-enter">
          <div className="flex items-start justify-between gap-2 border-b border-line pb-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink-muted capitalize">
                Saved {activeArtifact.kind}
              </p>
              <h3 className="truncate text-sm font-bold text-ink">{activeArtifact.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveArtifact(null)}
              aria-label="Close artifact preview"
              className="pr-btn-radius inline-flex h-11 w-11 shrink-0 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setArtifactView('preview')}
                className={`pr-pill inline-flex min-h-[44px] items-center border px-3.5 py-2 text-sm font-medium cursor-pointer ${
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
                className={`pr-pill inline-flex min-h-[44px] items-center gap-1 border px-3.5 py-2 text-sm font-medium cursor-pointer ${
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
                className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:border-line-strong cursor-pointer"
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
                className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1 border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:border-line-strong cursor-pointer"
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
