import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { AiProposedAction, NavTab } from '../types/study';
import {
  getActionDestination,
  loadAiThreads,
  saveAiThreads,
  updateAiThreadActionStatuses,
} from '../utils/aiChatStorage';
import { getThemeMeta } from '../data/themes';
import { getActiveAiInfo } from '../utils/localCatchUp';
import { loadOpenJarvisConfig, saveOpenJarvisConfig, sendOpenJarvisChat } from '../utils/openJarvis';
import { LocalUiAction, runLocalCoach } from '../utils/localCoach';
import { loadLocalCustomNotes } from '../utils/notebookEngine';
import { getPrivacyPrefs, updatePrivacyPrefs } from '../utils/privacyCrypto';
import { getExecutionBlocks } from '../utils/storage';
import {
  isSpeechSynthesisSupported,
  speakLocalText,
  stopLocalSpeech,
} from '../utils/localVoice';
import { streamWebEdgeChat, subscribeWebEdge } from '../utils/webEdgeAI';
import {
  GEMINI_HELIUM_LABEL,
  sendGeminiHeliumChat,
} from '../utils/geminiHelium';
import { scopeAiContext } from '../utils/privacy';
import { groupProposedActions } from '../utils/assistantContext';
import { SimpleMarkdown } from './SimpleMarkdown';
import { HeliumOrb3D } from './HeliumOrb3D';
import {
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
  useCompactAiContext,
} from './ai/shared';

interface QuickTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  engineLabel?: string;
  fallbackNote?: string;
  actions?: AiProposedAction[];
  uiActions?: LocalUiAction[];
}

interface FreefallQuickModalProps {
  open: boolean;
  onClose: () => void;
  initialPrompt?: string | null;
  initialDisplayLabel?: string | null;
  onInitialPromptConsumed?: () => void;
}

function getContextSuggestions(tab: NavTab, subjects: string[]): string[] {
  const firstSub = subjects[0] || 'focus';
  switch (tab) {
    case 'today':
      return [
        'Plan my day',
        `Log 45m ${firstSub} notes`,
        'Turn on Light Day',
      ];
    case 'syllabus':
      return [
        'Pick my next topic',
        'Break down my backlog',
        `Add chapter: ${firstSub} Review`,
      ];
    case 'tests':
      return [
        'Review mistakes',
        `Quiz me on ${firstSub}`,
        'Log mistake: double-check units',
      ];
    case 'grill':
      return [
        'Quiz me on weak topics',
        `Build 3 recall cards for ${firstSub}`,
        'Check open mistakes',
      ];
    case 'ai':
      return [
        'Plan my day',
        'Quiz me from my saved notes',
        'Review mistakes',
      ];
    case 'customize':
      return [
        'Toggle discreet mode',
        'Switch to dark mode',
        'Start focus timer',
      ];
    case 'overview':
    default:
      return [
        'Plan my day',
        'Quiz me on weak topics',
        'Help me start',
      ];
  }
}

export function FreefallQuickModal({
  open,
  onClose,
  initialPrompt,
  initialDisplayLabel,
  onInitialPromptConsumed,
}: FreefallQuickModalProps) {
  const {
    state,
    activeTab,
    selectedDate,
    setActiveTab,
    setTheme,
    startTimer,
    applyProposedActionsBatch,
    canUndoHelium,
    undoLastHeliumRun,
    showToast,
  } = useStudy();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Generation token: Stop/close/clear/new prompt invalidates any in-flight
  // generation, even if a provider ignores the abort signal and resolves.
  const generationRef = useRef(0);

  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [turns, setTurns] = useState<QuickTurn[]>([]);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  const stopGeneration = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  }, []);

  const ws = state.settings.workspace;
  const aiLabel =
    !ws.navLabels.ai || ws.navLabels.ai.trim().toLowerCase() === 'ai'
      ? 'Personal Assistant'
      : ws.navLabels.ai;
  const contextPrompts = useMemo(
    () => getContextSuggestions(activeTab, ws.subjects),
    [activeTab, ws.subjects]
  );
  const compactContext = useCompactAiContext();
  // Quick Ask follows the stored privacy-mode categories, but never
  // attaches raw notes because it has no per-message context preview.
  const workspaceContext = scopeAiContext(
    compactContext as unknown as Record<string, unknown>,
    { ...getPrivacyPrefs().aiContextFlags, notes: false }
  );

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setActiveAi(getActiveAiInfo());
      dialog.showModal();
      window.setTimeout(() => {
        // Avoid forcing the mobile keyboard open; touch users choose when to type.
        if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
        else headingRef.current?.focus();
      }, 40);
    } else if (!open && dialog.open) {
      stopGeneration();
      stopLocalSpeech();
      setSpeakingTurnId(null);
      dialog.close();
    }
  }, [open, stopGeneration]);

  useEffect(() => {
    if (turns.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [turns.length, busy]);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      abortRef.current?.abort();
      stopLocalSpeech();
      try {
        recRef.current?.stop();
      } catch {
        // Ignore teardown
      }
    };
  }, []);

  const speakTurn = useCallback(
    (turnId: string, text: string) => {
      if (speakingTurnId === turnId) {
        stopLocalSpeech();
        setSpeakingTurnId(null);
        return;
      }
      setSpeakingTurnId(turnId);
      const started = speakLocalText(text, {
        onEnd: () => setSpeakingTurnId((cur) => (cur === turnId ? null : cur)),
      });
      if (!started) setSpeakingTurnId(null);
    },
    [speakingTurnId]
  );

  const runPrompt = useCallback(
    async (rawText: string, forceLocal = false, spokeInput = false, displayLabel?: string) => {
      const text = rawText.trim();
      if (!text || busy) return;

      const userTurnId = `qu-${Date.now()}`;
      const visibleText = displayLabel?.trim() || text;
      setTurns((prev) => [...prev, { id: userTurnId, role: 'user', content: visibleText }]);
      setPrompt('');
      setBusy(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const generation = ++generationRef.current;
      const isCurrent = () =>
        generationRef.current === generation && !controller.signal.aborted;

      try {
        const threads = loadAiThreads();
        const activeThread = threads[0];
        const history = [...(activeThread?.messages ?? []).slice(-6)];
        const ojConfig = loadOpenJarvisConfig();
        const requestedProvider = forceLocal ? 'local-coach' : ojConfig.provider;
        let usedProvider = requestedProvider;
        let engineLabel = 'Local Coach';
        let fallbackNote: string | undefined;
        let replyText = 'Done.';
        let proposed: AiProposedAction[] = [];
        let uiActions: LocalUiAction[] | undefined;

        const runLocalFallback = (note?: string) => {
          const res = runLocalCoach({
            prompt: text,
            mode: 'general',
            state,
            selectedDate,
            localNotes: loadLocalCustomNotes(),
          });
          usedProvider = 'local-coach';
          engineLabel = 'Local Coach';
          fallbackNote = note;
          replyText = res.reply;
          proposed = res.actions;
          uiActions = res.uiActions;
        };

        if (requestedProvider === 'gemini') {
          try {
            const res = await sendGeminiHeliumChat({
              message: text,
              history: history.map((m) => ({ role: m.role, content: m.content })),
              workspaceContext,
              assistantMode: 'general',
              dryRun: false,
              signal: controller.signal,
            });
            replyText = res.reply;
            proposed = res.proposedActions;
            engineLabel = `${GEMINI_HELIUM_LABEL} · System AI`;
          } catch (gemErr) {
            if (!isCurrent() || (gemErr instanceof DOMException && gemErr.name === 'AbortError')) return;
            runLocalFallback(
              gemErr instanceof Error
                ? `${gemErr.message} Answered with Local Coach.`
                : 'Personal Assistant unavailable — answered instantly with Local Coach.'
            );
          }
        } else if (requestedProvider === 'browser-edge') {
          try {
            const res = await streamWebEdgeChat({
              systemPrompt: `You are ${aiLabel}, an on-device assistant inside ${ws.appName}. Active screen: ${activeTab}. Be concise and practical. Context: ${JSON.stringify(workspaceContext).slice(0, 2200)}`,
              history: history.map((m) => ({ role: m.role, content: m.content })),
              prompt: text,
              signal: controller.signal,
            });
            replyText = res.reply;
            engineLabel = `${res.modelUsed} · On-Device`;
          } catch (edgeErr) {
            if (!isCurrent() || (edgeErr instanceof DOMException && edgeErr.name === 'AbortError')) return;
            runLocalFallback('On-device model unavailable — answered instantly with Local Coach.');
          }
        } else if (requestedProvider === 'openjarvis') {
          try {
            const res = await sendOpenJarvisChat({
              baseUrl: ojConfig.baseUrl,
              model: ojConfig.model,
              systemPrompt: `You are ${aiLabel}, a private local assistant inside ${ws.appName}. Active screen: ${activeTab}. Be concise and practical. Context JSON: ${JSON.stringify(workspaceContext).slice(0, 5000)}`,
              messages: [
                ...history.map((m) => ({ role: m.role, content: m.content })),
                { role: 'user', content: text },
              ],
              signal: controller.signal,
            });
            replyText = res.reply;
            engineLabel = `${res.modelUsed} · Local Server`;
          } catch (srvErr) {
            if (!isCurrent() || (srvErr instanceof DOMException && srvErr.name === 'AbortError')) return;
            runLocalFallback('Local server unreachable — answered instantly with Local Coach.');
          }
        } else {
          runLocalFallback();
        }

        // Stopped/closed/superseded while generating: drop the result
        // entirely — no turn, no speech, no saved thread entry.
        if (!isCurrent()) return;

        const asstTurnId = `qa-${Date.now() + 1}`;
        setTurns((prev) => [
          ...prev,
          {
            id: asstTurnId,
            role: 'assistant',
            content: replyText,
            engineLabel,
            fallbackNote,
            actions: proposed,
            uiActions,
          },
        ]);

        if ((autoSpeak || spokeInput) && ttsSupported) {
          speakTurn(asstTurnId, replyText);
        }

        const now = new Date().toISOString();
        const updatedThreads = threads.map((t, i) =>
          i !== 0
            ? t
            : {
                ...t,
                updatedAt: now,
                messages: [
                  ...t.messages,
                  { id: `u-${Date.now()}`, role: 'user' as const, content: visibleText, createdAt: now },
                  {
                    id: `a-${Date.now() + 1}`,
                    role: 'assistant' as const,
                    provider: usedProvider,
                    content: replyText,
                    actions: proposed,
                    sources: [],
                    createdAt: now,
                  },
                ],
              }
        );
        saveAiThreads(updatedThreads);
        window.dispatchEvent(new Event('pr-ai-chat-updated'));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        if (generationRef.current === generation) setBusy(false);
      }
    },
    [
      activeTab,
      aiLabel,
      autoSpeak,
      busy,
      selectedDate,
      speakTurn,
      state,
      ttsSupported,
      workspaceContext,
      ws.appName,
    ]
  );

  // Auto-run prefilled prompts launched from Command Palette or LocalAiStrip
  useEffect(() => {
    if (!open || !initialPrompt?.trim()) return;
    const toRun = initialPrompt.trim();
    onInitialPromptConsumed?.();
    void runPrompt(toRun, false, false, initialDisplayLabel || undefined);
  }, [open, initialPrompt, initialDisplayLabel, onInitialPromptConsumed, runPrompt]);

  if (!open) return null;

  const handleVoice = () => {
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
    setSpeakingTurnId(null);
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript?.trim();
      if (text) {
        void runPrompt(text, false, true);
      }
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPrompt(prompt);
  };

  const handleDecision = (turnId: string, act: AiProposedAction, decision: 'apply' | 'dismiss') => {
    if (decision === 'apply') {
      const outcome = applyProposedActionsBatch([act]);
      if (!outcome.appliedIds.includes(act.id)) {
        showToast('That change could not be applied. Nothing was changed.', 'warning');
        return;
      }
    }
    const status = decision === 'apply' ? 'applied' : 'dismissed';
    updateAiThreadActionStatuses({ [act.id]: status });
    setTurns((prev) =>
      prev.map((t) =>
        t.id !== turnId
          ? t
          : {
              ...t,
              actions: t.actions?.map((a) =>
                a.id === act.id ? { ...a, status } : a
              ),
            }
      )
    );
  };

  const handleApplyAll = (turnId: string, pendingActions: AiProposedAction[]) => {
    const idSet = new Set(applyProposedActionsBatch(pendingActions).appliedIds);
    updateAiThreadActionStatuses(
      Object.fromEntries([...idSet].map((id) => [id, 'applied' as const]))
    );
    setTurns((prev) =>
      prev.map((t) =>
        t.id !== turnId
          ? t
          : {
              ...t,
              actions: t.actions?.map((a) =>
                idSet.has(a.id) ? { ...a, status: 'applied' as const } : a
              ),
            }
      )
    );
  };

  const handleUiAction = (act: LocalUiAction) => {
    if (act.kind === 'setTheme' && act.theme) {
      setTheme(act.theme);
      showToast(`Switched to ${getThemeMeta(act.theme).name}.`, 'info');
    } else if (act.kind === 'toggleDiscreet') {
      const next = !getPrivacyPrefs().discreetMode;
      updatePrivacyPrefs({ discreetMode: next });
      showToast(next ? 'Discreet mode on (tap or focus an area to peek).' : 'Discreet mode off.', 'info');
    } else if (act.kind === 'lockApp') {
      window.dispatchEvent(new Event('pr-lock-now'));
      onClose();
    } else if (act.kind === 'startTimer') {
      const blocks = getExecutionBlocks(state.settings);
      const slot = act.slotId || blocks.find((b) => !b.isRecovery)?.id || 'block1';
      startTimer(slot);
      setActiveTab('today');
      onClose();
    } else if (act.kind === 'navigate' && act.tab) {
      setActiveTab(act.tab);
      onClose();
    }
  };

  const handleSwitchToLocalCoach = () => {
    const cfg = loadOpenJarvisConfig();
    saveOpenJarvisConfig({ ...cfg, provider: 'local-coach' });
    setActiveAi(getActiveAiInfo());
    showToast('Switched to Local Coach (instant & offline).', 'info');
  };

  return (
    <dialog
      ref={dialogRef}
      className="pr-dialog"
      aria-labelledby="quick-assistant-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="pr-panel flex max-h-[100dvh] flex-col p-4 sm:max-h-[82dvh] sm:p-5 gap-3.5">
        <div className="mx-auto -mt-1 h-1.5 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <HeliumOrb3D size="sm" tone={activeAi.statusTone} />
            <div className="min-w-0">
              <h2 ref={headingRef} id="quick-assistant-title" tabIndex={-1} className="pr-heading-sm flex items-center gap-2 text-base font-bold text-ink outline-none">
                <span>Personal Assistant</span>
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="h-3 w-3" aria-hidden="true" />
                  <span>{activeAi.label}</span>
                </span>
                {activeAi.provider === 'gemini' && !activeAi.ready && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem('pr-ai-section', 'openjarvis');
                      } catch {
                        // Ignore
                      }
                      setActiveTab('ai');
                      window.dispatchEvent(new Event('pr-ai-navigate'));
                      onClose();
                    }}
                    className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Assistant Setup · API key →
                  </button>
                )}
                {activeAi.provider !== 'local-coach' && !activeAi.ready && (
                  <button
                    type="button"
                    onClick={handleSwitchToLocalCoach}
                    className="inline-flex min-h-[44px] items-center text-ink-secondary hover:text-ink hover:underline cursor-pointer"
                  >
                    Use Local Coach
                  </button>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {ttsSupported && (
              <button
                type="button"
                onClick={() => {
                  const next = !autoSpeak;
                  setAutoSpeak(next);
                  if (!next) {
                    stopLocalSpeech();
                    setSpeakingTurnId(null);
                  }
                }}
                aria-pressed={autoSpeak}
                aria-label={autoSpeak ? 'Turn off spoken replies' : 'Auto-speak replies'}
                title={autoSpeak ? 'Voice reply on' : 'Read replies aloud'}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                  autoSpeak
                    ? 'border-primary/40 bg-primary-soft text-primary'
                    : 'border-line bg-surface text-ink-secondary hover:text-ink'
                }`}
              >
                {autoSpeak ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            )}
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  stopGeneration();
                  stopLocalSpeech();
                  setSpeakingTurnId(null);
                  setTurns([]);
                }}
                aria-label="Clear quick chat"
                title="Start fresh"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close quick ${aiLabel}`}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full sm:rounded-lg border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Context-aware prompts when fresh */}
        {turns.length === 0 && !busy && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-ink-muted">
              Your central manager can plan, log, review mistakes, quiz you, and rebalance missed work. Start here, or ask anything below.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {contextPrompts.map((q, index) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    if (/^(log|add|toggle|switch|start|turn on)\b/i.test(q)) {
                      setPrompt(q);
                      inputRef.current?.focus();
                    } else {
                      void runPrompt(q, false, false, q);
                    }
                  }}
                  className={`pr-pill min-h-[44px] px-4 py-2 text-sm transition-colors cursor-pointer ${
                    index === 0
                      ? 'bg-primary font-semibold text-primary-ink hover:bg-primary-hover'
                      : 'border border-line bg-canvas font-medium text-ink-secondary hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Multi-turn conversation area */}
        {(turns.length > 0 || busy) && (
          <div role="log" aria-live="polite" aria-relevant="additions" aria-label="Personal Assistant conversation" className="min-h-0 flex-1 overflow-y-auto space-y-2.5 pr-1 pr-scroll-subtle">
            {turns.map((turn) => {
              if (turn.role === 'user') {
                return (
                  <div key={turn.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-xs text-primary-ink">
                      {turn.content}
                    </div>
                  </div>
                );
              }
              const pendingActions = (turn.actions ?? []).filter(
                (a) => !a.status || a.status === 'pending'
              );
              return (
                <div
                  key={turn.id}
                  className="rounded-2xl bg-surface-muted/55 p-3.5 space-y-2.5 text-sm"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span>
                      {turn.engineLabel || 'Local Coach'}
                      {turn.fallbackNote ? ` · ${turn.fallbackNote}` : ''}
                    </span>
                    {ttsSupported && (
                      <button
                        type="button"
                        onClick={() => speakTurn(turn.id, turn.content)}
                        aria-label={speakingTurnId === turn.id ? 'Stop speaking' : 'Read aloud'}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-lg font-medium text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
                      >
                        {speakingTurnId === turn.id ? (
                          <VolumeX className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                  <SimpleMarkdown content={turn.content} className="text-ink text-[13px]" />

                  {turn.uiActions && turn.uiActions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {turn.uiActions.map((ua) => (
                        <button
                          key={ua.id}
                          type="button"
                          onClick={() => handleUiAction(ua)}
                          className="pr-pill inline-flex min-h-[44px] items-center gap-1 border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-surface-muted cursor-pointer"
                        >
                          <ArrowRight className="h-3 w-3 text-primary" aria-hidden="true" />
                          <span>{ua.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {turn.actions && turn.actions.length > 0 && (
                    <div className="space-y-1.5 border-t border-line pt-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-ink">
                          Proposed changes ({pendingActions.length} waiting)
                        </p>
                        {canUndoHelium && (turn.actions ?? []).some((a) => a.status === 'applied') && (
                          <button
                            type="button"
                            onClick={() => undoLastHeliumRun()}
                            className="inline-flex min-h-[44px] items-center px-2 text-sm font-medium text-ink-secondary underline-offset-4 hover:text-ink hover:underline cursor-pointer"
                          >
                            Undo
                          </button>
                        )}
                      </div>
                      {pendingActions.length > 1 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleApplyAll(turn.id, pendingActions)}
                            className="pr-pill inline-flex min-h-[44px] items-center gap-1 bg-primary px-4 py-2 text-sm font-semibold text-primary-ink cursor-pointer"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                            Confirm all ({pendingActions.length})
                          </button>
                        </div>
                      )}
                      {groupProposedActions(turn.actions).map(({ group, actions: groupActions }) => (
                        <div key={group} className="space-y-1.5">
                          <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                            {group} · {groupActions.filter((a) => !a.status || a.status === 'pending').length} waiting
                          </p>
                          {groupActions.map((act) => {
                            const dest = getActionDestination(act.name);
                            return (
                          <div
                            key={act.id}
                            className="pr-control flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                          >
                            <span className="font-medium text-ink">{act.summary}</span>
                            {act.status === 'applied' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab(dest.tab);
                                  onClose();
                                }}
                                className="inline-flex min-h-[44px] items-center gap-1 px-2 text-recovery font-medium cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Applied · {dest.label}
                              </button>
                            ) : act.status === 'dismissed' ? (
                              <span className="text-ink-muted">Skipped</span>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDecision(turn.id, act, 'apply')}
                                  className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1 border border-primary bg-primary px-3.5 py-2 text-sm font-semibold text-primary-ink cursor-pointer"
                                >
                                  <Check className="h-4 w-4" aria-hidden="true" /> Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDecision(turn.id, act, 'dismiss')}
                                  className="pr-btn-radius inline-flex min-h-[44px] items-center border border-line px-3.5 py-2 text-sm text-ink-secondary cursor-pointer"
                                >
                                  Skip
                                </button>
                              </div>
                            )}
                          </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {busy && (
              <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-2xl bg-surface-muted/45 px-3.5 py-2.5 text-xs text-ink-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span className="flex-1">Your Personal Assistant is thinking…</span>
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 text-xs font-semibold text-ink cursor-pointer"
                >
                  Stop
                </button>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}

        {/* Composer */}
        <form onSubmit={(e) => void handleSubmit(e)} className="sticky bottom-0 flex items-center gap-2 bg-surface/95 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur">
          <button
            type="button"
            onClick={handleVoice}
            aria-label={listening ? 'Stop voice input' : 'Voice command (speaks reply back)'}
            title="Tap to speak — replies read aloud automatically"
            className={`pr-btn-radius inline-flex h-12 w-12 shrink-0 items-center justify-center border cursor-pointer ${
              listening
                ? 'border-alert bg-alert text-alert-ink'
                : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
          </button>
          <input
            ref={inputRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              listening
                ? 'Listening…'
                : 'Ask anything, log time, add a task, or run a command…'
            }
            aria-label="Ask your Personal Assistant"
            className="pr-control h-12 min-w-0 flex-1 px-3.5 text-base sm:text-sm"
          />
          <button
            type="submit"
            disabled={busy || !prompt.trim()}
            aria-label="Send message"
            className="pr-btn-radius inline-flex h-12 min-w-12 items-center justify-center gap-1 border border-primary bg-primary px-4 text-sm font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </form>

        <div className="flex items-center justify-between border-t border-line pt-2 text-[11px] text-ink-muted">
          <span>Changes preview first. You confirm.<span className="pr-keyboard-hint"> · ⌘J anytime</span></span>
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                try {
                  window.sessionStorage.setItem('pr-ai-section', 'openjarvis');
                } catch {
                  // Ignore
                }
                setActiveTab('ai');
                window.dispatchEvent(new Event('pr-ai-navigate'));
                onClose();
              }}
              className="inline-flex min-h-[44px] items-center px-2 font-medium text-ink-secondary hover:text-ink hover:underline cursor-pointer"
            >
              Setup
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('ai');
                onClose();
              }}
              className="inline-flex min-h-[44px] items-center gap-1 px-2 font-medium text-primary hover:underline cursor-pointer"
            >
              <span>Open Personal Assistant</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        </div>
      </div>
    </dialog>
  );
}
