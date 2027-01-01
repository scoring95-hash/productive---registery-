import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Compass,
  Loader2,
  Mic,
  MicOff,
  Play,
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

const AUTO_APPLY_KEY = 'productive_registry_helium_auto_apply_v1';

function loadAutoApply(): boolean {
  try {
    return localStorage.getItem(AUTO_APPLY_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveAutoApply(val: boolean): void {
  try {
    localStorage.setItem(AUTO_APPLY_KEY, val ? 'true' : 'false');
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
    startTimer,
    showToast,
  } = useStudy();

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoApply, setAutoApply] = useState<boolean>(() => loadAutoApply());
  const [result, setResult] = useState<HeliumCommandResult | null>(null);
  const [actionsState, setActionsState] = useState<AiProposedAction[]>([]);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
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
      if (!text && !forceMode) return;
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
        setResult(res);
        setActionsState(res.actions);

        if (autoApply && res.actions.length > 0) {
          const batchRes = applyProposedActionsBatch(res.actions);
          if (batchRes.applied > 0) {
            setActionsState((prev) =>
              prev.map((a) => ({ ...a, status: 'applied' }))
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
        setBusy(false);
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
      setActionsState((prev) =>
        prev.map((a) => (a.id === act.id ? { ...a, status: 'applied' } : a))
      );
    }
  };

  const handleApplyAll = () => {
    const pending = actionsState.filter((a) => a.status !== 'applied' && a.status !== 'dismissed');
    if (pending.length === 0) return;
    const outcome = applyProposedActionsBatch(pending);
    if (outcome.applied > 0) {
      setActionsState((prev) =>
        prev.map((a) =>
          pending.some((p) => p.id === a.id) ? { ...a, status: 'applied' } : a
        )
      );
    }
  };

  const pendingActions = actionsState.filter((a) => a.status !== 'applied' && a.status !== 'dismissed');

  const ringRadius = 22;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (Math.max(0, Math.min(100, brief.paceScore)) / 100) * ringCirc;

  return (
    <section
      aria-label="Helium Command Head"
      className="pr-hero-card p-5 sm:p-6 space-y-4"
    >
        {/* Top Row: 3D Helium Core + Identity + Controls + Pace Ring */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            <HeliumOrb3D size="lg" tone={orbTone} label="Helium Command Head 3D Core" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="pr-heading text-xl font-bold tracking-[-0.02em] sm:text-2xl">
                  Helium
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
                  {activeAi.provider === 'gemini' && activeAi.ready
                    ? 'Gemini Helium Live'
                    : 'Autopilot Ready'}
                </span>
              </div>
              <p className="pr-hero-card-muted mt-0.5 text-xs sm:text-[13px] leading-snug">
                Tell me what you need — I sort out your day, track pace, shift missed tasks into off days, and run the whole app.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={autoApply}
              onClick={() => {
                const next = !autoApply;
                setAutoApply(next);
                saveAutoApply(next);
                showToast(
                  next
                    ? 'Autopilot ON: Helium applies plans automatically (with Undo).'
                    : 'Ask-first ON: Helium previews actions before applying.',
                  'info'
                );
              }}
              title="Automatically apply Helium plans with 1-click Undo"
              className={`pr-pill inline-flex min-h-[34px] items-center gap-1.5 px-3 text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                autoApply
                  ? 'bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-300/45'
                  : 'pr-hero-card-btn-subtle'
              }`}
            >
              <Zap className="h-3 w-3" aria-hidden="true" />
              <span>{autoApply ? 'Auto-Apply ON' : 'Preview First'}</span>
            </button>

            <div className="flex items-center gap-2" title={`Live Pace Score: ${brief.paceScore}/100 (${brief.paceLabel})`}>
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
                <p className="font-mono text-lg font-bold tabular-nums">{brief.paceScore}</p>
                <p className="pr-hero-card-muted text-[10px] font-semibold uppercase tracking-wide">
                  {brief.paceLabel}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Live 4-Part Situation Strip */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-white/8 px-3 py-2.5 ring-1 ring-white/10">
            <p className="pr-hero-card-muted text-[10.5px] font-medium">Where you are</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums truncate">
              {brief.roadmapDone}/{brief.roadmapTotal} done · {brief.todayHoursDone}h/{brief.todayHoursTarget}h
            </p>
          </div>
          <div className="rounded-xl bg-white/8 px-3 py-2.5 ring-1 ring-white/10">
            <p className="pr-hero-card-muted text-[10.5px] font-medium">Pace status</p>
            <p className="mt-0.5 text-xs font-semibold truncate">
              {brief.paceLabel} · {brief.weekHoursDone}h/{brief.weekHoursTarget}h wk
            </p>
          </div>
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
            className="rounded-xl bg-white/8 px-3 py-2.5 text-left ring-1 ring-white/10 transition-colors hover:bg-white/14 cursor-pointer"
          >
            <p className="pr-hero-card-muted text-[10.5px] font-medium">Next move (tap)</p>
            <p className="mt-0.5 truncate text-xs font-semibold">
              {brief.nextMoves[0]?.label || 'Start focus block'}
            </p>
          </button>
          <button
            type="button"
            onClick={() => void runPrompt('Manage my missed tasks into my off days', 'rebalance')}
            className="rounded-xl bg-white/8 px-3 py-2.5 text-left ring-1 ring-white/10 transition-colors hover:bg-white/14 cursor-pointer"
          >
            <p className="pr-hero-card-muted text-[10.5px] font-medium">Off-day safety net</p>
            <p className="mt-0.5 truncate text-xs font-semibold">
              {brief.missedCount > 0
                ? `${brief.missedCount} missed → tap to rebalance`
                : brief.nextOffDay
                  ? `Clear · ${brief.nextOffDay.label}`
                  : 'All clear · add an off day'}
            </p>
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
              placeholder='Tell Helium anything — "sort out everything", "I missed today, shift to off day", "am I on pace?"'
              aria-label="Command Gemini Helium"
              className="w-full min-h-[46px] rounded-2xl border border-white/18 bg-black/22 px-4 pr-20 text-sm text-white placeholder:text-white/55 focus:border-white/45 focus:outline-none shadow-inner"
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
                  aria-label={autoSpeak ? 'Mute Helium voice replies' : 'Speak Helium replies'}
                  title={autoSpeak ? 'Voice replies ON' : 'Voice replies OFF'}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                    autoSpeak || speaking ? 'bg-white/24 text-white' : 'text-white/65 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
                </button>
              )}
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-label={listening ? 'Stop listening' : 'Speak to Helium'}
                title={listening ? 'Listening… click to stop' : 'Speak command'}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  listening ? 'bg-rose-500 text-white' : 'text-white/75 hover:bg-white/14 hover:text-white'
                }`}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Mic className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            aria-label="Run Helium command"
            disabled={busy || !input.trim()}
            className="pr-hero-card-btn inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 px-4 sm:px-5 text-xs font-bold disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{busy ? 'Thinking…' : 'Run'}</span>
          </button>
        </form>

        {/* One-Click Autonomous Action Chips */}
        <div className="pr-scroll-x flex items-center gap-2 pb-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runPrompt('Sort out everything — there is nothing to do myself.', 'autopilot')}
            className="pr-hero-card-btn shrink-0 inline-flex min-h-[34px] items-center gap-1.5 px-3.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sort Out Everything</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runPrompt('Where am I right now and am I going on pace?', 'status')}
            className="pr-hero-card-btn-subtle shrink-0 inline-flex min-h-[34px] items-center gap-1.5 px-3.5 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Where Am I &amp; Pace?</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runPrompt('I could not finish missed tasks — manage them in my off days.', 'rebalance')}
            className="pr-hero-card-btn-subtle shrink-0 inline-flex min-h-[34px] items-center gap-1.5 px-3.5 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Shift Missed → Off Days</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const firstBlock = state.settings.customBlocks?.find((b) => !b.isRecovery)?.id || 'block1';
              startTimer(firstBlock);
            }}
            className="pr-hero-card-btn-subtle shrink-0 inline-flex min-h-[34px] items-center gap-1.5 px-3.5 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span>Start Focus Now</span>
          </button>
          {canUndoHelium && (
            <button
              type="button"
              onClick={() => {
                if (undoLastHeliumRun()) {
                  setActionsState((prev) => prev.map((a) => ({ ...a, status: 'pending' })));
                }
              }}
              className="pr-pill shrink-0 inline-flex min-h-[34px] items-center gap-1.5 bg-white/20 px-3.5 text-xs font-semibold text-white ring-1 ring-white/30 hover:bg-white/30 cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Undo Last Run</span>
            </button>
          )}
        </div>

        {/* Live Response, Off-Day Recovery Plan & Action Execution Queue */}
        {result && (
          <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/20 space-y-3.5 animate-soft-in">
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
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200 hover:underline cursor-pointer"
                  >
                    <span>Connect Gemini Helium Key</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setActionsState([]);
                  }}
                  aria-label="Clear Helium reply"
                  className="inline-flex items-center gap-1 text-[11px] text-white/75 hover:text-white cursor-pointer"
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
                    Action Plan ({pendingActions.length} ready · {actionsState.length - pendingActions.length} done)
                  </p>
                  {pendingActions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyAll}
                      className="pr-pill inline-flex min-h-[30px] items-center gap-1.5 bg-white px-3.5 text-[11px] font-bold text-slate-900 shadow-sm hover:bg-white/90 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Apply All ({pendingActions.length})</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {actionsState.map((act) => {
                    const done = act.status === 'applied';
                    return (
                      <div
                        key={act.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white/12 px-3 py-2 text-[11px] ring-1 ring-white/20"
                      >
                        <span className="min-w-0 truncate font-medium text-white">{act.summary}</span>
                        {done ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-emerald-200 font-semibold">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Done
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleApplyOne(act)}
                            className="pr-pill shrink-0 bg-white/25 px-3 py-1 text-[10.5px] font-semibold text-white ring-1 ring-white/30 hover:bg-white/35 cursor-pointer"
                          >
                            Apply
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
    </section>
  );
}
