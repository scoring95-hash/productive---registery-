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
  onInitialPromptConsumed?: () => void;
}

function getContextSuggestions(tab: NavTab, subjects: string[]): string[] {
  const firstSub = subjects[0] || 'focus';
  switch (tab) {
    case 'today':
      return [
        'Plan my remaining blocks',
        `Log 45m ${firstSub} notes`,
        'Turn on Light Day',
      ];
    case 'syllabus':
      return [
        'Pick my next priority topic',
        'Break down my backlog',
        `Add chapter: ${firstSub} Review`,
      ];
    case 'tests':
      return [
        'Find mistake patterns',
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
        'Daily briefing',
        'Quiz me from my saved notes',
        'Check weak spots',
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
        'Plan my day calmly',
        'Quiz me on weak topics',
        'Check what needs attention',
      ];
  }
}

export function FreefallQuickModal({
  open,
  onClose,
  initialPrompt,
  onInitialPromptConsumed,
}: FreefallQuickModalProps) {
  const {
    state,
    activeTab,
    selectedDate,
    setActiveTab,
    setTheme,
    startTimer,
    applyProposedAction,
    showToast,
  } = useStudy();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [turns, setTurns] = useState<QuickTurn[]>([]);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  const ws = state.settings.workspace;
  const aiLabel =
    !ws.navLabels.ai || ws.navLabels.ai.trim().toLowerCase() === 'ai'
      ? 'Personal Assistant'
      : ws.navLabels.ai;
  const contextPrompts = useMemo(
    () => getContextSuggestions(activeTab, ws.subjects),
    [activeTab, ws.subjects]
  );
  const workspaceContext = useCompactAiContext();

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
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else if (!open && dialog.open) {
      abortRef.current?.abort();
      abortRef.current = null;
      stopLocalSpeech();
      setSpeakingTurnId(null);
      setBusy(false);
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (turns.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [turns.length, busy]);

  useEffect(() => {
    return () => {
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
    async (rawText: string, forceLocal = false, spokeInput = false) => {
      const text = rawText.trim();
      if (!text || busy) return;

      const userTurnId = `qu-${Date.now()}`;
      setTurns((prev) => [...prev, { id: userTurnId, role: 'user', content: text }]);
      setPrompt('');
      setBusy(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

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
            if (gemErr instanceof DOMException && gemErr.name === 'AbortError') return;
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
            if (edgeErr instanceof DOMException && edgeErr.name === 'AbortError') return;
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
            if (srvErr instanceof DOMException && srvErr.name === 'AbortError') return;
            runLocalFallback('Local server unreachable — answered instantly with Local Coach.');
          }
        } else {
          runLocalFallback();
        }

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
                  { id: `u-${Date.now()}`, role: 'user' as const, content: text, createdAt: now },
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
        setBusy(false);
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
    void runPrompt(toRun);
  }, [open, initialPrompt, onInitialPromptConsumed, runPrompt]);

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
    if (decision === 'apply') applyProposedAction(act);
    setTurns((prev) =>
      prev.map((t) =>
        t.id !== turnId
          ? t
          : {
              ...t,
              actions: t.actions?.map((a) =>
                a.id === act.id
                  ? { ...a, status: decision === 'apply' ? 'applied' : 'dismissed' }
                  : a
              ),
            }
      )
    );
  };

  const handleApplyAll = (turnId: string, pendingActions: AiProposedAction[]) => {
    pendingActions.forEach((act) => applyProposedAction(act));
    const idSet = new Set(pendingActions.map((a) => a.id));
    setTurns((prev) =>
      prev.map((t) =>
        t.id !== turnId
          ? t
          : {
              ...t,
              actions: t.actions?.map((a) =>
                idSet.has(a.id) ? { ...a, status: 'applied' } : a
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
      showToast(next ? 'Discreet mode on (hover to peek).' : 'Discreet mode off.', 'info');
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
      aria-label="Personal Assistant quick ask"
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
              <h2 className="pr-heading-sm flex items-center gap-2 text-sm font-bold text-ink">
                <span>{activeAi.provider === 'gemini' ? 'Personal Assistant' : `Ask ${aiLabel}`}</span>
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
                    className="font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Set up key →
                  </button>
                )}
                {activeAi.provider !== 'local-coach' && !activeAi.ready && (
                  <button
                    type="button"
                    onClick={handleSwitchToLocalCoach}
                    className="text-ink-secondary hover:text-ink hover:underline cursor-pointer"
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
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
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
                  stopLocalSpeech();
                  setSpeakingTurnId(null);
                  setTurns([]);
                }}
                aria-label="Clear quick chat"
                title="Start fresh"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close quick ${aiLabel}`}
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full sm:rounded-lg border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Context-aware prompts when fresh */}
        {turns.length === 0 && !busy && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-ink-muted">
              Suggested for this screen
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {contextPrompts.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void runPrompt(q)}
                  className="pr-pill min-h-[34px] border border-line bg-canvas px-3 py-1 text-xs text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Multi-turn conversation area */}
        {(turns.length > 0 || busy) && (
          <div className="min-h-0 flex-1 overflow-y-auto space-y-2.5 pr-1 pr-scroll-subtle">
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
                        className="inline-flex items-center gap-1 font-medium text-ink-secondary hover:text-ink cursor-pointer"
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
                          className="pr-pill inline-flex min-h-[30px] items-center gap-1 border border-line-strong bg-surface px-3 py-1 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer"
                        >
                          <ArrowRight className="h-3 w-3 text-primary" aria-hidden="true" />
                          <span>{ua.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {turn.actions && turn.actions.length > 0 && (
                    <div className="space-y-1.5 border-t border-line pt-2.5">
                      {pendingActions.length > 1 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleApplyAll(turn.id, pendingActions)}
                            className="pr-pill inline-flex min-h-[28px] items-center gap-1 bg-primary px-3 py-0.5 text-[11px] font-semibold text-primary-ink cursor-pointer"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            Apply all ({pendingActions.length})
                          </button>
                        </div>
                      )}
                      {turn.actions.map((act) => {
                        const dest = getActionDestination(act.name);
                        return (
                          <div
                            key={act.id}
                            className="pr-control flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 text-xs"
                          >
                            <span className="font-medium text-ink">{act.summary}</span>
                            {act.status === 'applied' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab(dest.tab);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 text-recovery font-medium cursor-pointer"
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
                                  className="pr-btn-radius inline-flex min-h-[30px] items-center gap-1 border border-primary bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-ink cursor-pointer"
                                >
                                  <Check className="h-3 w-3" aria-hidden="true" /> Apply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDecision(turn.id, act, 'dismiss')}
                                  className="pr-btn-radius min-h-[30px] border border-line px-2.5 py-0.5 text-[11px] text-ink-secondary cursor-pointer"
                                >
                                  Skip
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {busy && (
              <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-2xl bg-surface-muted/45 px-3.5 py-2.5 text-xs text-ink-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Your Personal Assistant is thinking…</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}

        {/* Composer */}
        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleVoice}
            aria-label={listening ? 'Stop voice input' : 'Voice command (speaks reply back)'}
            title="Tap to speak — replies read aloud automatically"
            className={`pr-btn-radius inline-flex h-10 w-10 shrink-0 items-center justify-center border cursor-pointer ${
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
            className="pr-control h-10 min-w-0 flex-1 px-3 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !prompt.trim()}
            aria-label="Send message"
            className="pr-btn-radius inline-flex h-10 items-center justify-center gap-1 border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </form>

        <div className="flex items-center justify-between border-t border-line pt-2 text-[11px] text-ink-muted">
          <span>Changes wait for your confirmation<span className="pr-keyboard-hint"> · ⌘J anytime</span></span>
          <button
            type="button"
            onClick={() => {
              setActiveTab('ai');
              onClose();
            }}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
          >
            <span>Open Personal Assistant</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>
    </dialog>
  );
}
