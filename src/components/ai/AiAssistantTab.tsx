import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  isSpeechSynthesisSupported,
  loadVoicePrefs,
  saveVoicePrefs,
  speakText,
  stopSpeaking,
  VoicePrefs,
} from '../../utils/voiceChat';
import {
  getWebEdgeSnapshot,
  streamWebEdgeChat,
  subscribeWebEdge,
} from '../../utils/webEdgeAI';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { VoiceChatPanel } from './VoiceChatPanel';
import {
  downloadTextFile,
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
  useCompactAiContext,
  useServerCapabilities,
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
  'local-coach': {
    label: 'Local Coach',
    short: 'Local Coach',
    badge: 'FREE · Ready',
    hint: 'Works right now offline — plan days, quiz yourself & log sessions',
  },
  'browser-edge': {
    label: 'Tablet AI (Gemma)',
    short: 'Tablet AI',
    badge: 'FREE · WebGPU',
    hint: 'Runs Gemma directly inside Chrome on your tablet — no PC needed',
  },
  openjarvis: {
    label: 'PC Server',
    short: 'PC Server',
    badge: 'FREE · Local',
    hint: 'Connects to OpenJarvis, Ollama, or LiteRT-LM on a laptop/PC',
  },
  'server-gemini': {
    label: 'Gemini Cloud',
    short: 'Gemini',
    badge: 'Optional API',
    hint: 'Uses a Gemini API key when running locally or in AI Studio',
  },
};

export function AiAssistantTab({
  briefingSignal,
  onBriefingConsumed,
  voiceOpenSignal = 0,
  onVoiceSignalConsumed,
  onOpenOpenJarvis,
  onOpenNotebookLM,
}: {
  briefingSignal: number;
  onBriefingConsumed?: () => void;
  voiceOpenSignal?: number;
  onVoiceSignalConsumed?: () => void;
  onOpenOpenJarvis?: () => void;
  onOpenNotebookLM?: () => void;
}) {
  const { state, selectedDate, setActiveTab, showToast, applyProposedAction } = useStudy();
  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];
  const compactContext = useCompactAiContext();
  const serverCaps = useServerCapabilities();
  const geminiAvailable = serverCaps.geminiConfigured;

  const [threads, setThreads] = useState<AiChatThread[]>(() => loadAiThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => loadAiThreads()[0]?.id || 'default');
  const [showThreadsDrawer, setShowThreadsDrawer] = useState(false);
  const [showMobileOptions, setShowMobileOptions] = useState(false);

  const [provider, setProvider] = useState<AiProviderId>(() => loadOpenJarvisConfig().provider);
  const [ojConfig, setOjConfig] = useState(() => loadOpenJarvisConfig());
  const [geminiModel, setGeminiModel] = useState<'gemini-helium' | 'gemini-4-hydrogen' | 'gemini-4-carbon'>('gemini-helium');
  const [webEdgeSnap, setWebEdgeSnap] = useState(() => getWebEdgeSnapshot());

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
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

  // Voice Chat & Read-Aloud state
  const [voiceChatOpen, setVoiceChatOpen] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const ttsSupported = isSpeechSynthesisSupported();

  // Claude-style Artifact Inspector Side Panel
  const [activeArtifact, setActiveArtifact] = useState<LocalArtifact | null>(null);
  const [artifactView, setArtifactView] = useState<'preview' | 'raw'>('preview');

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastBriefingRef = useRef<number>(0);
  const lastVoiceRef = useRef<number>(0);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0],
    [threads, activeThreadId]
  );
  const messages = activeThread?.messages ?? [WELCOME_MESSAGE];

  useEffect(() => {
    saveAiThreads(threads);
  }, [threads]);

  // If stale config selected cloud Gemini on a host without GEMINI_API_KEY, fall back to Local Coach cleanly
  useEffect(() => {
    if (!geminiAvailable && provider === 'server-gemini') {
      setProvider('local-coach');
      const cfg = loadOpenJarvisConfig();
      if (cfg.provider === 'server-gemini') {
        saveOpenJarvisConfig({ ...cfg, provider: 'local-coach' });
      }
    }
  }, [geminiAvailable, provider]);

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
    const onVoicePrefs = () => setVoicePrefs(loadVoicePrefs());
    window.addEventListener('pr-ai-chat-updated', onSync);
    window.addEventListener('pr-openjarvis-config-updated', onOjSync);
    window.addEventListener('pr-voice-prefs-updated', onVoicePrefs);
    return () => {
      window.removeEventListener('pr-ai-chat-updated', onSync);
      window.removeEventListener('pr-openjarvis-config-updated', onOjSync);
      window.removeEventListener('pr-voice-prefs-updated', onVoicePrefs);
    };
  }, []);

  useEffect(() => {
    if (voiceOpenSignal > 0 && voiceOpenSignal !== lastVoiceRef.current) {
      lastVoiceRef.current = voiceOpenSignal;
      onVoiceSignalConsumed?.();
      stopSpeaking();
      setSpeakingMsgId(null);
      setVoiceChatOpen(true);
    }
  }, [voiceOpenSignal, onVoiceSignalConsumed]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, chatBusy, activeThreadId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopSpeaking();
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

  const maybeAutoSpeak = (msgId: string, text: string, fromVoiceModal: boolean) => {
    if (fromVoiceModal || !voicePrefs.autoSpeak || !ttsSupported) return;
    speakText({
      text,
      prefs: voicePrefs,
      onStart: () => setSpeakingMsgId(msgId),
      onEnd: () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)),
      onError: () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)),
    });
  };

  const toggleSpeakMessage = (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    if (!ttsSupported) {
      showToast('Read aloud is not supported in this browser.', 'warning');
      return;
    }
    speakText({
      text,
      prefs: voicePrefs,
      onStart: () => setSpeakingMsgId(msgId),
      onEnd: () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)),
      onError: () => {
        setSpeakingMsgId(null);
        showToast('Could not play audio reply here.', 'warning');
      },
    });
  };

  const sendMessage = async (
    overrideText?: string,
    forceMode?: AssistantMode,
    isRetry = false,
    forceProvider?: AiProviderId,
    fromVoiceModal = false
  ): Promise<string | null> => {
    const prompt = (overrideText ?? chatInput).trim();
    if (!prompt || chatBusy) return null;

    const chosenMode = forceMode ?? assistantMode;
    const chosenProvider = forceProvider ?? provider;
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
      if (chosenProvider === 'local-coach') {
        const scopedState = {
          ...state,
          chapters: ctxFlags.roadmap ? state.chapters : [],
          errorLog: ctxFlags.errors ? state.errorLog : [],
          youtubeSources: ctxFlags.youtube ? state.youtubeSources : [],
        };
        const localRes = runLocalCoach({
          prompt,
          mode: chosenMode,
          state: scopedState,
          selectedDate,
          localNotes: ctxFlags.notes ? loadLocalCustomNotes() : [],
        });
        const msgId = `a-${Date.now()}`;
        const assistantMsg: AiChatMessage = {
          id: msgId,
          role: 'assistant',
          provider: 'local-coach',
          content: localRes.reply,
          actions: localRes.actions,
          artifact: localRes.artifact,
          createdAt: new Date().toISOString(),
        };
        updateActiveMessages((prev) => [...prev, assistantMsg]);
        if (localRes.artifact) {
          setActiveArtifact(localRes.artifact);
          setArtifactView('preview');
        }
        maybeAutoSpeak(msgId, localRes.reply, fromVoiceModal);
        return localRes.reply;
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
          fromVoiceModal ? 'The user is in voice chat. Keep your reply concise (2–4 short sentences) and natural to hear aloud.' : 'Keep responses compact and helpful.',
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
        maybeAutoSpeak(msgId, edgeRes.reply, fromVoiceModal);
        return edgeRes.reply;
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
          fromVoiceModal ? 'The user is talking via voice chat. Reply concisely in natural spoken English without tables or long lists.' : 'Use clean Markdown headings and bullet lists when helpful.',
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

        const msgId = `a-${Date.now()}`;
        updateActiveMessages((prev) => [
          ...prev,
          {
            id: msgId,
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
        maybeAutoSpeak(msgId, ojRes.reply, fromVoiceModal);
        return ojRes.reply;
      }

      // Server Gemini
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: prompt,
          history: historySnapshot.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          workspaceContext: buildScopedContext(),
          dryRun,
          assistantMode: chosenMode,
          geminiModel,
        }),
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data) {
        throw new Error(
          data?.error ||
            'Server Gemini API is not active on this host. Switch to Local Coach (instant offline) or Tablet AI (free WebGPU) with one click below.'
        );
      }

      const proposed: AiProposedAction[] = Array.isArray(data.proposedActions)
        ? data.proposedActions.map((a: AiProposedAction) => ({ ...a, status: 'pending' }))
        : [];
      const replyText = data.reply || 'Done.';
      const artifact: LocalArtifact | undefined =
        replyText.length > 260 && /^#+\s|\n-\s|\n\d\.\s/m.test(replyText)
          ? {
              id: `gm-art-${Date.now()}`,
              title: prompt.slice(0, 38) || 'Gemini Study Plan',
              kind: chosenMode === 'quiz' ? 'quiz' : chosenMode === 'coach' ? 'plan' : 'notes',
              markdown: replyText,
            }
          : undefined;

      const msgId = `a-${Date.now()}`;
      updateActiveMessages((prev) => [
        ...prev,
        {
          id: msgId,
          role: 'assistant',
          provider: 'server-gemini',
          content: replyText,
          actions: proposed,
          sources: Array.isArray(data.sources) ? data.sources : [],
          artifact,
          createdAt: new Date().toISOString(),
        },
      ]);
      if (artifact) {
        setActiveArtifact(artifact);
        setArtifactView('preview');
      }
      maybeAutoSpeak(msgId, replyText, fromVoiceModal);
      return replyText;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast('Response stopped.', 'info');
        return null;
      }
      const errMsg = err instanceof Error ? err.message : 'Something went wrong.';
      updateActiveMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          provider: chosenProvider,
          content: errMsg,
          error: true,
          createdAt: new Date().toISOString(),
        },
      ]);
      if (fromVoiceModal) throw err;
      return null;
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
    rec.lang = voicePrefs.lang;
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
      {/* Left Rail: Claude-style Thread Sidebar (collapsible on mobile) */}
      <aside className="lg:col-span-3 space-y-3">
        <div className="pr-panel p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleNewThread}
              className="pr-btn-radius flex-1 inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-3 py-2 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>New Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMobileOptions((v) => !v)}
              aria-expanded={showMobileOptions}
              className="pr-btn-radius lg:hidden inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-2 text-[11px] font-medium text-ink-secondary cursor-pointer"
            >
              <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span className="max-w-[96px] truncate">{PROVIDER_META[provider].short}</span>
              {showMobileOptions ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowThreadsDrawer((v) => !v)}
              aria-expanded={showThreadsDrawer}
              className="pr-btn-radius lg:hidden inline-flex items-center border border-line bg-surface px-2.5 py-2 text-[11px] font-medium text-ink-secondary cursor-pointer"
            >
              {threads.length} chats
            </button>
          </div>

          {/* Engine Selector Card (always visible on desktop, expandable on phone/tablet) */}
          <div
            className={`${
              showMobileOptions ? 'block' : 'hidden'
            } lg:block space-y-1.5 border-t border-line pt-2.5`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              AI Engine
            </p>
            <div className="space-y-1">
              {(['local-coach', 'browser-edge', 'openjarvis', ...(geminiAvailable ? ['server-gemini'] : [])] as AiProviderId[]).map((pid) => {
                const meta = PROVIDER_META[pid];
                const active = provider === pid;
                const badgeText =
                  pid === 'browser-edge'
                    ? webEdgeSnap.status === 'ready'
                      ? 'Loaded'
                      : 'Load in Tab'
                    : meta.badge;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handleSelectProvider(pid)}
                    title={meta.hint}
                    className={`pr-card w-full px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-primary bg-primary-soft/55 text-ink'
                        : 'bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold">{meta.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap ${
                          active
                            ? 'bg-primary text-primary-ink'
                            : 'bg-surface-muted text-ink-muted'
                        }`}
                      >
                        {badgeText}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-ink-muted">
                      {meta.hint}
                    </p>
                  </button>
                );
              })}
            </div>
            {provider === 'browser-edge' && webEdgeSnap.status !== 'ready' && onOpenOpenJarvis && (
              <button
                type="button"
                onClick={onOpenOpenJarvis}
                className="pr-btn-radius w-full border border-primary bg-primary-soft px-2.5 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
              >
                Load Gemma on Tablet →
              </button>
            )}
            {provider === 'server-gemini' && (
              <label className="block space-y-1 pt-1 text-[10px] text-ink-muted">
                <span>Cloud Model</span>
                <select
                  value={geminiModel}
                  onChange={(e) =>
                    setGeminiModel(
                      e.target.value as 'gemini-helium' | 'gemini-4-hydrogen' | 'gemini-4-carbon'
                    )
                  }
                  className="pr-control w-full px-2 py-1 text-[11px] font-mono"
                >
                  <option value="gemini-helium">gemini-helium (Fast)</option>
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced)</option>
                  <option value="gemini-4-carbon">gemini-4-carbon (Frontier · Paid API)</option>
                </select>
              </label>
            )}
            {provider === 'openjarvis' && (
              <div className="flex items-center justify-between text-[10px] text-ink-muted px-0.5">
                <span className="truncate font-mono">{ojConfig.model || 'auto model'}</span>
                {onOpenOpenJarvis && (
                  <button
                    type="button"
                    onClick={onOpenOpenJarvis}
                    className="text-primary font-medium hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Configure →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Thread List */}
          <div
            className={`${
              showThreadsDrawer ? 'block' : 'hidden'
            } lg:block space-y-1.5 border-t border-line pt-2.5`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Conversations ({threads.length})
            </p>
            <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
              {threads.map((t) => {
                const isActive = t.id === activeThread?.id;
                return (
                  <div
                    key={t.id}
                    className={`group flex items-center justify-between gap-1 rounded-[var(--radius-btn)] border px-2.5 py-1.5 text-xs transition-colors ${
                      isActive
                        ? 'border-primary/60 bg-primary-soft/45 text-ink font-medium'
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
                        className="opacity-60 hover:opacity-100 hover:text-alert cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Knowledge Attachments (Claude Projects style) */}
          <div
            className={`${
              showMobileOptions ? 'block' : 'hidden'
            } lg:block space-y-2 border-t border-line pt-2.5`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Attached Knowledge
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'roadmap', label: `Roadmap (${state.chapters.filter((c) => c.status !== 'Done').length})` },
                { key: 'errors', label: `Errors (${state.errorLog.filter((e) => e.status === 'Revisit').length})` },
                { key: 'youtube', label: `YouTube (${youtubeSources.length})` },
                { key: 'notes', label: `Notes (${localNoteCount})` },
              ].map((item) => {
                const k = item.key as keyof typeof ctxFlags;
                const on = ctxFlags[k];
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setCtxFlags((prev) => ({ ...prev, [k]: !prev[k] }))}
                    className={`pr-pill border px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                      on
                        ? 'border-primary/60 bg-primary-soft/50 text-ink'
                        : 'border-line bg-canvas text-ink-muted line-through'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </aside>

      {/* Center: Conversation Stage */}
      <div
        className={`pr-panel flex min-h-[600px] flex-col p-4 ${
          activeArtifact ? 'lg:col-span-5' : 'lg:col-span-9'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div className="flex flex-wrap items-center gap-1">
            {ASSISTANT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.hint}
                onClick={() => setAssistantMode(m.id)}
                className={`pr-pill border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  assistantMode === m.id
                    ? 'border-primary bg-primary text-primary-ink'
                    : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ttsSupported && (
              <button
                type="button"
                onClick={() => {
                  const next = !voicePrefs.autoSpeak;
                  const updated = { ...voicePrefs, autoSpeak: next };
                  setVoicePrefs(updated);
                  saveVoicePrefs(updated);
                  if (!next) {
                    stopSpeaking();
                    setSpeakingMsgId(null);
                  }
                  showToast(
                    next ? 'Auto-read ON — replies will be spoken aloud.' : 'Auto-read OFF.',
                    'info'
                  );
                }}
                aria-pressed={voicePrefs.autoSpeak}
                title="Automatically read AI replies aloud"
                className={`pr-pill inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  voicePrefs.autoSpeak
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
                }`}
              >
                {voicePrefs.autoSpeak ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{voicePrefs.autoSpeak ? 'Auto-read On' : 'Auto-read'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDryRun((v) => !v)}
              className={`pr-pill inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                dryRun
                  ? 'border-boards bg-boards-soft text-boards'
                  : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{dryRun ? 'Preview Only' : 'Ask to Apply'}</span>
            </button>

            {messages.length > 1 && (
              <button
                type="button"
                onClick={handleExportChat}
                title="Export thread as Markdown"
                className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span className="hidden sm:inline">Export</span>
              </button>
            )}

            {activeArtifact && (
              <button
                type="button"
                onClick={() => setActiveArtifact(null)}
                title="Collapse artifact panel"
                className="pr-btn-radius hidden lg:inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
              >
                <PanelRightClose className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto py-4 pr-1 max-h-[470px] pr-scroll-subtle">
          {messages.length === 1 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pb-1">
              {[
                {
                  title: '3-Block Daily Plan',
                  sub: 'Balanced schedule from backlog & errors',
                  prompt: 'Look at my backlog and suggest a calm 3-block plan for today.',
                  mode: 'coach' as AssistantMode,
                },
                {
                  title: 'Active-Recall Quiz',
                  sub: `Test weak spots in ${subjects[0]}`,
                  prompt: `Quiz me on my weakest pending topics in ${subjects[0]} and make flashcards.`,
                  mode: 'quiz' as AssistantMode,
                },
                {
                  title: 'Quick Session Log',
                  sub: `Log 60m ${subjects[0]} with notes`,
                  prompt: `Log 60m ${subjects[0]} session with notes revised`,
                  mode: 'general' as AssistantMode,
                },
                {
                  title: 'Weak-Spot Audit',
                  sub: 'Plain-language single next action',
                  prompt: 'Give me a plain-language audit of my biggest weak spot right now.',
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
                  className="pr-card bg-canvas p-3 text-left transition-colors hover:border-primary cursor-pointer"
                >
                  <p className="text-xs font-semibold text-ink">{card.title}</p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">{card.sub}</p>
                </button>
              ))}
            </div>
          )}

          {messages.map((msg, idx) => {
            const pendingActions = (msg.actions ?? []).filter((a) => a.status === 'pending');
            const isLast = idx === messages.length - 1;
            const provBadge =
              msg.role === 'assistant' && msg.provider
                ? msg.provider === 'browser-edge'
                  ? `Tablet AI${msg.model ? ` · ${msg.model}` : ''}`
                  : msg.provider === 'openjarvis'
                    ? `PC Server${msg.model ? ` · ${msg.model}` : ''}`
                    : msg.provider === 'server-gemini'
                      ? 'Gemini'
                      : 'Local Coach · Free'
                : null;

            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`pr-card max-w-[94%] px-4 py-3 text-sm ${
                    msg.role === 'user'
                      ? 'border-primary/35 bg-primary-soft/80 text-ink'
                      : msg.error
                        ? 'border-alert/40 bg-alert-soft text-alert'
                        : 'border-line bg-canvas text-ink'
                  }`}
                >
                  {provBadge && (
                    <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      {msg.provider === 'openjarvis' || msg.provider === 'browser-edge' ? (
                        <Cpu className="h-3 w-3 text-primary" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-primary" />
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
                          Run with Local Coach (Free)
                        </button>
                      )}
                      {(msg.provider === 'browser-edge' || msg.provider === 'openjarvis') && onOpenOpenJarvis && (
                        <button
                          type="button"
                          onClick={onOpenOpenJarvis}
                          className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink cursor-pointer"
                        >
                          {msg.provider === 'browser-edge' ? 'Load Model on Tablet' : 'Local AI Settings'}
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
                      className="mt-3 flex w-full items-center justify-between gap-2 rounded-[var(--radius-btn)] border border-primary/40 bg-primary-soft/40 px-3 py-2 text-left text-xs hover:border-primary cursor-pointer transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate font-semibold text-ink">
                          Artifact: {msg.artifact.title}
                        </span>
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                        Inspect <PanelRightOpen className="h-3 w-3" />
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
                        {(msg.sources ?? []).map((src) => (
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
                      <div className="flex items-center gap-3">
                        {ttsSupported && (
                          <button
                            type="button"
                            onClick={() => toggleSpeakMessage(msg.id, msg.content)}
                            className={`inline-flex items-center gap-1 cursor-pointer ${
                              speakingMsgId === msg.id
                                ? 'text-primary font-semibold'
                                : 'hover:text-ink'
                            }`}
                          >
                            {speakingMsgId === msg.id ? (
                              <>
                                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" aria-hidden="true" />
                                <span>Listen</span>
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

          {chatBusy && (
            <div className="flex items-center gap-2 px-1 text-xs text-ink-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>
                {provider === 'browser-edge'
                  ? 'Generating on tablet GPU…'
                  : provider === 'openjarvis'
                    ? 'Waiting for local PC server…'
                    : 'Generating response…'}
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
              aria-label="Message AI assistant"
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={
                listening
                  ? 'Listening… speak clearly'
                  : provider === 'local-coach'
                    ? 'Try: "Plan today", "Quiz me on weak topics", or "Log 60m session"'
                    : 'Ask anything… Shift+Enter for new line'
              }
              className="pr-control min-h-[44px] flex-1 resize-none px-3.5 py-2.5 text-sm"
            />

            {chatBusy ? (
              <button
                type="button"
                onClick={stopGeneration}
                className="pr-btn-radius inline-flex h-11 shrink-0 items-center gap-1.5 border border-alert bg-alert-soft px-3.5 text-xs font-semibold text-alert cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : chatInput.trim() ? (
              <button
                type="submit"
                className="pr-btn-radius inline-flex h-11 shrink-0 items-center gap-1.5 border border-primary bg-primary px-4 text-xs font-semibold text-primary-ink cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setSpeakingMsgId(null);
                  setVoiceChatOpen(true);
                }}
                aria-label="Start hands-free voice chat"
                title="Start Voice Chat"
                className="pr-btn-radius inline-flex h-11 shrink-0 items-center gap-1.5 border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
              >
                <AudioLines className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Voice</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-ink-muted">
            <span>
              Using <strong className="text-ink-secondary">{PROVIDER_META[provider].label}</strong> ·{' '}
              {PROVIDER_META[provider].badge}
            </span>
            <span className="flex items-center gap-2">
              {onOpenNotebookLM && (
                <button
                  type="button"
                  onClick={onOpenNotebookLM}
                  className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"
                >
                  <BookOpen className="h-3 w-3" /> NotebookLM Studio
                </button>
              )}
              <span>Ctrl/Cmd + J quick ask</span>
            </span>
          </div>
        </form>
      </div>

      {/* Right Rail: Claude-style Artifact Inspector Drawer */}
      {activeArtifact && (
        <aside className="pr-panel flex min-h-[420px] max-h-[640px] flex-col p-4 lg:col-span-4 pr-artifact-enter">
          <div className="flex items-start justify-between gap-2 border-b border-line pb-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">
                Artifact · {activeArtifact.kind}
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
                  showToast('Artifact downloaded.', 'success');
                }}
                className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-line-strong cursor-pointer"
              >
                <Download className="h-3 w-3" /> .md
              </button>
            </div>
          </div>

          <div className="mt-3 flex-1 overflow-y-auto pr-card bg-canvas p-3.5 pr-scroll-subtle">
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

      <VoiceChatPanel
        open={voiceChatOpen}
        onClose={() => setVoiceChatOpen(false)}
        engineLabel={PROVIDER_META[provider].label}
        engineBadge={PROVIDER_META[provider].badge}
        busy={chatBusy}
        lastReply={
          [...messages]
            .reverse()
            .find((m) => m.role === 'assistant' && !m.error)?.content || ''
        }
        onSendTurn={(spokenText) =>
          sendMessage(spokenText, assistantMode, false, provider, true)
        }
      />
    </section>
  );
}
