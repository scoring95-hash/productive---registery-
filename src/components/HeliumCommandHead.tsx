import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Undo2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { AiProposedAction } from '../types/study';
import { getActiveAiInfo } from '../utils/localCatchUp';
import {
  buildHeliumSituationBrief,
  HeliumCommandMode,
  HeliumCommandResult,
  runHeliumCommand,
} from '../utils/heliumBrain';
import {
  isSpeechSynthesisSupported,
  speakLocalText,
  stopLocalSpeech,
} from '../utils/localVoice';
import { subscribeWebEdge } from '../utils/webEdgeAI';
import { HeliumOrb3D } from './HeliumOrb3D';
import { SimpleMarkdown } from './SimpleMarkdown';
import { getSpeechRecognitionCtor, SpeechRecognitionInstance } from './ai/shared';
import {
  getPrivacyPrefs,
  vaultGetItem,
  vaultSetItem,
} from '../utils/privacyCrypto';
import { updateAiThreadActionStatuses } from '../utils/aiChatStorage';
import { describeAiActionDetail } from '../utils/aiActionGuard';
import { groupProposedActions } from '../utils/assistantContext';

const AUTO_APPLY_KEY = 'productive_registry_helium_auto_apply_v1';

function loadAutoApply(): boolean {
  try {
    // Auto-apply is a Connected-mode opt-in only; Private/Balanced always preview.
    if (getPrivacyPrefs().mode !== 'connected') return false;
    return (vaultGetItem(AUTO_APPLY_KEY) ?? localStorage.getItem(AUTO_APPLY_KEY)) === 'true';
  } catch {
    return false;
  }
}

function saveAutoApply(val: boolean): void {
  try {
    vaultSetItem(AUTO_APPLY_KEY, val ? 'true' : 'false');
    localStorage.removeItem(AUTO_APPLY_KEY);
  } catch {
    // Ignore storage errors
  }
}

function formatDateShort(dateKey: string): string {
  try {
    return new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return dateKey;
  }
}

export function HeliumCommandHead({
  onOpenAiEngines,
}: {
  onOpenAiEngines?: () => void;
}) {
  const {
    state,
    selectedDate,
    applyProposedAction,
    applyProposedActionsBatch,
    undoLastHeliumRun,
    canUndoHelium,
    showToast,
  } = useStudy();

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoApply, setAutoApply] = useState<boolean>(() => loadAutoApply());
  const [privacyMode, setPrivacyMode] = useState(() => getPrivacyPrefs().mode);
  const [result, setResult] = useState<HeliumCommandResult | null>(null);
  const [actionsState, setActionsState] = useState<AiProposedAction[]>([]);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  // Generation token: a superseded/unmounted run must not set results or
  // auto-apply actions after the user has moved on.
  const generationRef = useRef(0);
  const busyRef = useRef(false);
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  useEffect(() => {
    const sync = () => {
      setActiveAi(getActiveAiInfo());
      setPrivacyMode(getPrivacyPrefs().mode);
      setAutoApply(loadAutoApply());
    };
    const focusBar = () => inputRef.current?.focus();
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('pr-focus-helium-head', focusBar);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('pr-focus-helium-head', focusBar);
      generationRef.current += 1;
      busyRef.current = false;
      stopLocalSpeech();
      try {
        recRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, []);


  const brief = useMemo(
    () => buildHeliumSituationBrief(state, selectedDate),
    [state, selectedDate]
  );

  const orbTone =
    activeAi.provider === 'gemini' && activeAi.ready
      ? 'ready'
      : brief.paceStatus === 'behind' || brief.missedCount > 0
        ? 'warning'
        : activeAi.statusTone;

  const paceRingColor =
    brief.paceStatus === 'ahead' || brief.paceStatus === 'on_track'
      ? 'var(--hero-card-accent)'
      : brief.paceStatus === 'slightly_behind'
        ? '#F59E0B'
        : '#F87171';

  const runPrompt = useCallback(
    async (rawText: string, forceMode?: HeliumCommandMode) => {
      const text = rawText.trim();
      if ((!text && !forceMode) || busyRef.current) return;
      busyRef.current = true;
      const generation = ++generationRef.current;
      setBusy(true);
      stopLocalSpeech();
      setSpeaking(false);
      try {
        const res = await runHeliumCommand({
          prompt: text || (forceMode === 'autopilot' ? 'Sort out everything for me' : forceMode === 'rebalance' ? 'Manage my missed tasks into off days' : 'Where am I and am I on pace?'),
          state,
          selectedDate,
          forceMode,
        });
        if (generationRef.current !== generation) return;
        setResult(res);
        setActionsState(res.actions);

        if (autoApply && !forceMode && res.actions.length > 0) {
          const batchRes = applyProposedActionsBatch(res.actions, { autoApply: true });
          if (batchRes.appliedIds.length > 0) {
            const appliedSet = new Set(batchRes.appliedIds);
            updateAiThreadActionStatuses(
              Object.fromEntries(batchRes.appliedIds.map((id) => [id, 'applied' as const]))
            );
            setActionsState((prev) =>
              prev.map((a) => (appliedSet.has(a.id) ? { ...a, status: 'applied' } : a))
            );
          }
        }

        if (autoSpeak && ttsSupported) {
          const plain = res.reply.replace(/[*_`#>-]/g, ' ').replace(/\s+/g, ' ').trim();
          setSpeaking(true);
          speakLocalText(plain.slice(0, 420), {
            onEnd: () => setSpeaking(false),
          });
        }
      } finally {
        if (generationRef.current === generation) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [state, selectedDate, autoApply, autoSpeak, ttsSupported, applyProposedActionsBatch]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const text = input;
    setInput('');
    void runPrompt(text);
  };

  const handleVoiceToggle = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast('Voice input is not supported in this browser.', 'warning');
      return;
    }
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // Ignore
      }
      setListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || '';
        setListening(false);
        if (transcript) {
          setInput(transcript);
          void runPrompt(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
        showToast('Could not capture voice. Try typing or check mic permissions.', 'warning');
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      showToast('Microphone unavailable.', 'warning');
    }
  };

  const handleApplyOne = (act: AiProposedAction) => {
    const outcome = applyProposedAction(act);
    if (outcome.ok) {
      updateAiThreadActionStatuses({ [act.id]: 'applied' });
      setActionsState((prev) =>
        prev.map((a) => (a.id === act.id ? { ...a, status: 'applied' } : a))
      );
    }
  };

  const handleApplyAll = () => {
    const pending = actionsState.filter((a) => a.status !== 'applied' && a.status !== 'dismissed');
    if (pending.length === 0) return;
    const outcome = applyProposedActionsBatch(pending);
    if (outcome.appliedIds.length > 0) {
      const appliedSet = new Set(outcome.appliedIds);
      updateAiThreadActionStatuses(
        Object.fromEntries(outcome.appliedIds.map((id) => [id, 'applied' as const]))
      );
      setActionsState((prev) =>
        prev.map((a) => (appliedSet.has(a.id) ? { ...a, status: 'applied' } : a))
      );
    }
  };

  const pendingActions = actionsState.filter((a) => a.status !== 'applied' && a.status !== 'dismissed');

  const noWorkYet =
    brief.todayHoursDone === 0 && brief.weekHoursDone === 0 &&
    brief.roadmapDone === 0 && brief.streak === 0 && brief.goalsDone === 0;
  const paceDisplayScore = noWorkYet ? '—' : String(brief.paceScore);
  const paceDisplayLabel = noWorkYet ? 'No pace yet' : brief.paceLabel;
  const ringRadius = 22;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - ((noWorkYet ? 0 : Math.max(0, Math.min(100, brief.paceScore))) / 100) * ringCirc;

  return (
    <section
      aria-label="Personal Assistant"
      className="pr-hero-card p-4 space-y-4 sm:p-6"
    >
        {/* Top Row: 3D Helium Core + Identity + Controls + Pace Ring */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            <HeliumOrb3D size="md" tone={orbTone} label="Personal Assistant" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="pr-heading text-xl font-bold tracking-[-0.02em] sm:text-2xl">
                  Personal Assistant
                </h2>
                <span className="pr-pill inline-flex items-center gap-1.5 bg-white/12 px-2.5 py-0.5 text-[10.5px] font-semibold">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      activeAi.provider === 'gemini' && activeAi.ready
                        ? 'bg-emerald-400'
                        : 'bg-amber-300'
                    }`}
                    aria-hidden="true"
                  />
                  {activeAi.provider === 'gemini' && activeAi.ready ? 'Personal Assistant Live' : 'Autopilot Ready'}
                </span>
              </div>
              <p className="pr-hero-card-muted mt-0.5 text-xs sm:text-[13px] leading-snug">
                Your central manager for the whole system: plan, review, quiz, log, and rebalance from one place.
              </p>
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto sm:shrink-0 sm:justify-start">
            <div className="flex items-center gap-2" title={noWorkYet ? 'No pace score yet — log your first session' : `Live Pace Score: ${brief.paceScore}/100 (${brief.paceLabel})`}>
              <svg width="54" height="54" viewBox="0 0 54 54" className="shrink-0 -rotate-90" aria-hidden="true">
                <circle
                  cx="27"
                  cy="27"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="4.5"
                />
                <circle
                  cx="27"
                  cy="27"
                  r={ringRadius}
                  fill="none"
                  stroke={paceRingColor}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="leading-tight">
                <p className="pr-hero-card-muted text-[10px] font-semibold uppercase tracking-wide">
                  Pace
                </p>
                <p className="font-mono text-lg font-bold tabular-nums">{paceDisplayScore}</p>
                <p className="pr-hero-card-muted text-[10px] font-semibold uppercase tracking-wide">
                  {paceDisplayLabel}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Calm one-line situation summary (detail lives in Overview below) */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="pr-hero-card-muted tabular-nums">
            {brief.todayHoursDone}h of {brief.todayHoursTarget}h today
            {brief.missedCount > 0 ? ` · ${brief.missedCount} missed` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              const first = brief.nextMoves[0];
              if (first?.action) {
                applyProposedAction(first.action);
              } else {
                void runPrompt('What should I do right now?', 'autopilot');
              }
            }}
            className="inline-flex min-h-[44px] items-center text-left font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
          >
            Next: {brief.nextMoves[0]?.label || 'Start a focus block'}
          </button>
        </div>

        {/* Single Natural-Language Command Bar */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="relative flex flex-1 items-center">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask anything — “plan today”, “quiz me”, “log 40m Physics”…"
              aria-label="Command Personal Assistant"
              className="w-full min-h-[52px] rounded-2xl border border-white/18 bg-black/22 px-4 pr-36 text-sm sm:min-h-[52px] sm:pr-36 text-white placeholder:text-white/55 focus:border-white/45 focus:outline-none shadow-inner"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {ttsSupported && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoSpeak;
                    setAutoSpeak(next);
                    if (!next) {
                      stopLocalSpeech();
                      setSpeaking(false);
                    }
                  }}
                  aria-label={autoSpeak ? 'Mute voice replies' : 'Speak replies aloud'}
                  title={autoSpeak ? 'Voice replies ON' : 'Voice replies OFF'}
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                    autoSpeak || speaking ? 'bg-white/24 text-white' : 'text-white/65 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
                </button>
              )}
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-label={listening ? 'Stop listening' : 'Speak to your Personal Assistant'}
                title={listening ? 'Listening… click to stop' : 'Speak command'}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  listening ? 'bg-rose-500 text-white' : 'text-white/75 hover:bg-white/14 hover:text-white'
                }`}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Mic className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            aria-label="Send to Personal Assistant"
            disabled={busy || !input.trim()}
            className="pr-hero-card-btn inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 px-4 sm:px-5 text-xs font-bold disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{busy ? 'Thinking…' : 'Ask'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-[11px] leading-relaxed text-white/70" role="status">
            {autoApply
              ? 'Auto-apply is on for low-impact additions only. Moves, completions, removals, and study/tech logs still preview first, with undo after applying.'
              : 'Changes preview first. You confirm.'}
          </p>
          <details className="group relative">
            <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center text-[11px] font-semibold text-white/80 underline-offset-4 hover:text-white hover:underline">
              Assistant options
            </summary>
            <div className="mt-1 max-w-sm rounded-2xl bg-black/35 p-3 ring-1 ring-white/20">
              {privacyMode === 'connected' ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoApply}
                  aria-label="Auto-apply low-impact additions"
                  onClick={() => {
                    const next = !autoApply;
                    setAutoApply(next);
                    saveAutoApply(next);
                    showToast(
                      next
                        ? 'Auto-apply ON for low-impact additions only. Moves, completions, removals, and study/tech logs always wait for your review (Undo available).'
                        : 'Ask-first ON: your Personal Assistant previews actions before applying.',
                      'info'
                    );
                  }}
                  className={`pr-pill inline-flex min-h-[44px] items-center gap-2 px-3.5 text-xs font-semibold cursor-pointer ${
                    autoApply
                      ? 'bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-300/45'
                      : 'pr-hero-card-btn-subtle'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Auto-apply low-impact additions: {autoApply ? 'On' : 'Off'}</span>
                </button>
              ) : (
                <p className="text-[11px] leading-relaxed text-white/75">
                  Preview-first is always on in Private and Balanced modes. Auto-apply is an optional Connected-mode setting for low-impact additions only.
                </p>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-white/65">
                API key, provider, and local-engine setup live in Assistant → Setup. The Assistant also works with the local fallback when no key is connected.
              </p>
            </div>
          </details>
        </div>

        {/* Suggested workflows */}
        <div className="grid grid-cols-1 gap-2 pb-0.5 min-[360px]:grid-cols-2 min-[520px]:flex min-[520px]:items-center min-[520px]:overflow-x-auto min-[520px]:pr-scroll-x">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runPrompt('Plan my day and preview any changes before applying them.', 'autopilot')}
            className="pr-hero-card-btn inline-flex min-h-[44px] w-full min-[360px]:col-span-2 min-[520px]:col-span-1 items-center gap-1.5 px-3.5 text-left text-xs font-semibold cursor-pointer min-[520px]:w-auto min-[520px]:shrink-0 min-[520px]:whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Plan my day</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runPrompt('Move my missed work to off days and preview the moves before applying them.', 'rebalance')}
            className="pr-hero-card-btn-subtle inline-flex min-h-[44px] w-full items-center gap-1.5 px-3.5 text-left text-xs font-medium cursor-pointer min-[520px]:w-auto min-[520px]:shrink-0 min-[520px]:whitespace-nowrap"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rebalance missed work</span>
          </button>
          {canUndoHelium && (
            <button
              type="button"
              onClick={() => {
                if (undoLastHeliumRun()) {
                  setActionsState((prev) => prev.map((a) => ({ ...a, status: 'pending' })));
                }
              }}
              className="pr-pill shrink-0 inline-flex min-h-[44px] items-center gap-1.5 bg-white/20 px-3.5 text-xs font-semibold text-white ring-1 ring-white/30 hover:bg-white/30 cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Undo last Assistant changes</span>
            </button>
          )}
        </div>

        {/* Live Response, Off-Day Recovery Plan & Action Execution Queue */}
        {result && (
          <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/20 space-y-3.5 animate-soft-in" role="log" aria-live="polite" aria-label="Personal Assistant reply and proposed changes">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white">
                <HeliumOrb3D size="xs" tone={result.usedCloud ? 'ready' : 'local'} />
                <span>{result.engineLabel}</span>
              </span>
              <div className="flex items-center gap-2">
                {!activeAi.ready && onOpenAiEngines && (
                  <button
                    type="button"
                    onClick={onOpenAiEngines}
                    className="inline-flex min-h-[44px] items-center gap-1 px-2 text-[11px] font-semibold text-amber-200 hover:underline cursor-pointer"
                  >
                    <span>Assistant Setup · API key</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setActionsState([]);
                  }}
                  aria-label="Clear Personal Assistant reply"
                  className="inline-flex min-h-[44px] items-center gap-1 px-2 text-[11px] text-white/75 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Hide</span>
                </button>
              </div>
            </div>

            <div className="text-xs leading-relaxed text-white [&_strong]:text-white [&_li]:my-0.5">
              <SimpleMarkdown content={result.reply} className="text-xs text-white" />
            </div>

            {/* Visual Off-Day Rebalance Table */}
            {result.rebalancePlan && result.rebalancePlan.moves.length > 0 && (
              <div className="space-y-1.5 rounded-xl bg-white/10 p-3 ring-1 ring-white/15">
                <p className="text-[11px] font-semibold text-white">
                  Proposed Off-Day Schedule ({result.rebalancePlan.moves.length} move{result.rebalancePlan.moves.length === 1 ? '' : 's'} · {result.rebalancePlan.totalMovedHrs}h balanced safely)
                </p>
                <div className="divide-y divide-white/15">
                  {result.rebalancePlan.moves.slice(0, 6).map((m, idx) => (
                    <div key={`${m.taskId}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px]">
                      <div className="min-w-0">
                        <span className="font-semibold text-white">{m.title}</span>
                        <span className="ml-1.5 text-white/75 font-mono">{m.hours}h</span>
                      </div>
                      <div className="inline-flex items-center gap-1.5 text-white shrink-0">
                        <span className="rounded-md bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">
                          {formatDateShort(m.fromDate)}
                        </span>
                        <ArrowRight className="h-3 w-3 text-white/65" aria-hidden="true" />
                        <span className="rounded-md bg-emerald-500/30 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-100">
                          {formatDateShort(m.toDate)} · {m.toSlot}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Executable Action Cards */}
            {actionsState.length > 0 && (
              <div className="space-y-2 pt-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-white">
                    Proposed changes — preview ({pendingActions.length} waiting · {actionsState.length - pendingActions.length} done)
                  </p>
                  {pendingActions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyAll}
                      className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 bg-white px-4 text-xs font-bold text-slate-900 shadow-sm hover:bg-white/90 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Confirm all ({pendingActions.length})</span>
                    </button>
                  )}
                </div>

                {groupProposedActions(actionsState).map(({ group, actions: groupActions }) => (
                  <div key={group} className="space-y-1.5">
                    <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-white/70">
                      {group} · {groupActions.filter((a) => !a.status || a.status === 'pending').length} waiting
                    </p>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {groupActions.map((act) => {
                    const done = act.status === 'applied';
                    const detail = describeAiActionDetail(act.name, act.args, selectedDate);
                    return (
                      <div
                        key={act.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white/12 px-3 py-2 text-[11px] ring-1 ring-white/20"
                      >
                        <span className="min-w-0">
                          <span className="block font-medium leading-snug text-white">{act.summary}</span>
                          {detail && (
                            <span className="mt-0.5 block break-words leading-snug text-white/70">
                              Exact change: {detail}
                            </span>
                          )}
                        </span>
                        {done ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-emerald-200 font-semibold">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Done
                          </span>
                        ) : act.status === 'dismissed' ? (
                          <span className="shrink-0 text-white/60">Skipped</span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyOne(act)}
                              className="pr-pill inline-flex min-h-[44px] items-center bg-white/25 px-3.5 py-1 text-xs font-semibold text-white ring-1 ring-white/30 hover:bg-white/35 cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                updateAiThreadActionStatuses({ [act.id]: 'dismissed' });
                                setActionsState((prev) =>
                                  prev.map((a) =>
                                    a.id === act.id ? { ...a, status: 'dismissed' } : a
                                  )
                                );
                              }}
                              className="pr-pill inline-flex min-h-[44px] items-center px-3 py-1 text-xs font-medium text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
                            >
                              Skip
                            </button>
                          </span>
                        )}
                      </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
    </section>
  );
}
