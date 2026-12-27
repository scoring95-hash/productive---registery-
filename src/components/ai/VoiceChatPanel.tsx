import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  cleanTextForSpeech,
  describeSpeechError,
  extractLatestTranscript,
  getAvailableVoices,
  getSpeechRecCtor,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  loadVoicePrefs,
  saveVoicePrefs,
  speakText,
  SpeechRecInstance,
  stopSpeaking,
  VOICE_LANGUAGES,
  VoiceLang,
  VoicePrefs,
} from '../../utils/voiceChat';

type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';

interface VoiceChatPanelProps {
  open: boolean;
  onClose: () => void;
  engineLabel: string;
  engineBadge: string;
  onSendTurn: (spokenText: string) => Promise<string | null>;
  busy?: boolean;
  lastReply?: string;
}

const SPEED_OPTIONS = [0.85, 1, 1.15, 1.3];

export function VoiceChatPanel({
  open,
  onClose,
  engineLabel,
  engineBadge,
  onSendTurn,
  busy = false,
  lastReply = '',
}: VoiceChatPanelProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const recRef = useRef<SpeechRecInstance | null>(null);
  const latestTranscriptRef = useRef('');
  const manuallyStoppedRef = useRef(false);
  const mountedOpenRef = useRef(false);

  const [prefs, setPrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [showSettings, setShowSettings] = useState(false);

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [muted, setMuted] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const [spokenReply, setSpokenReply] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [textFallback, setTextFallback] = useState('');

  const recSupported = isSpeechRecognitionSupported();
  const ttsSupported = isSpeechSynthesisSupported();

  // Keep voices updated (Android Chrome loads them asynchronously)
  useEffect(() => {
    const refresh = () => setVoices(getAvailableVoices());
    refresh();
    if (ttsSupported && typeof window !== 'undefined') {
      window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
      };
    }
  }, [ttsSupported]);

  // Sync prefs if changed elsewhere
  useEffect(() => {
    const onPrefs = () => setPrefs(loadVoicePrefs());
    window.addEventListener('pr-voice-prefs-updated', onPrefs);
    return () => window.removeEventListener('pr-voice-prefs-updated', onPrefs);
  }, []);

  const updatePrefs = (patch: Partial<VoicePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  };

  const stopListening = useCallback(() => {
    manuallyStoppedRef.current = true;
    try {
      recRef.current?.stop();
    } catch {
      // Ignore
    }
    recRef.current = null;
  }, []);

  const stopAllAudio = useCallback(() => {
    stopListening();
    stopSpeaking();
    setPhase('idle');
  }, [stopListening]);

  // Manage native modal dialog lifecycle cleanly
  useEffect(() => {
    const dialog = dialogRef.current;
    mountedOpenRef.current = open;
    if (!open) {
      stopAllAudio();
      if (dialog?.open) dialog.close();
      return;
    }
    if (!dialog) return;
    setVoiceError(null);
    setLiveCaption('');
    setSpokenReply(lastReply);
    setPhase('idle');
    if (!dialog.open) dialog.showModal();
    return () => {
      mountedOpenRef.current = false;
      stopAllAudio();
    };
  }, [open, lastReply, stopAllAudio]);

  useEffect(() => {
    return () => {
      mountedOpenRef.current = false;
      stopAllAudio();
    };
  }, [stopAllAudio]);

  const startListeningRef = useRef<() => void>(() => undefined);

  const submitTurn = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) {
        setPhase('idle');
        return;
      }
      setLiveCaption(cleaned);
      setPhase('thinking');
      setVoiceError(null);

      try {
        const reply = await onSendTurn(cleaned);
        if (!mountedOpenRef.current) return;
        if (!reply) {
          setPhase('idle');
          return;
        }
        setSpokenReply(reply);

        if (muted || !ttsSupported) {
          setPhase('idle');
          return;
        }

        speakText({
          text: reply,
          prefs,
          onStart: () => {
            if (mountedOpenRef.current) setPhase('speaking');
          },
          onEnd: () => {
            if (!mountedOpenRef.current) return;
            if (prefs.handsFree && recSupported && !manuallyStoppedRef.current) {
              window.setTimeout(() => {
                if (mountedOpenRef.current && !manuallyStoppedRef.current) {
                  startListeningRef.current();
                }
              }, 280);
            } else {
              setPhase('idle');
            }
          },
          onError: () => {
            if (mountedOpenRef.current) setPhase('idle');
          },
        });
      } catch (err) {
        if (!mountedOpenRef.current) return;
        setVoiceError(err instanceof Error ? err.message : 'Could not get a reply.');
        setPhase('idle');
      }
    },
    [muted, onSendTurn, prefs, recSupported, ttsSupported]
  );

  const startListening = useCallback(() => {
    const SpeechRec = getSpeechRecCtor();
    if (!SpeechRec) {
      setVoiceError(
        'Live mic chat needs Chrome, Edge, or Safari. You can still type below and hear spoken replies.'
      );
      setPhase('idle');
      return;
    }

    stopSpeaking();
    manuallyStoppedRef.current = false;
    latestTranscriptRef.current = '';
    setLiveCaption('');
    setVoiceError(null);

    try {
      recRef.current?.abort?.();
    } catch {
      // Ignore
    }

    const rec = new SpeechRec();
    rec.lang = prefs.lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (ev) => {
      const { combined } = extractLatestTranscript(ev);
      if (combined) {
        latestTranscriptRef.current = combined;
        setLiveCaption(combined);
      }
    };

    rec.onerror = (ev) => {
      const msg = describeSpeechError(ev.error);
      if (msg) setVoiceError(msg);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'audio-capture') {
        manuallyStoppedRef.current = true;
      }
      setPhase('idle');
    };

    rec.onend = () => {
      recRef.current = null;
      if (!mountedOpenRef.current) return;
      const captured = latestTranscriptRef.current.trim();
      if (captured && !manuallyStoppedRef.current) {
        latestTranscriptRef.current = '';
        void submitTurn(captured);
      } else {
        setPhase((cur) => (cur === 'listening' ? 'idle' : cur));
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setPhase('listening');
    } catch {
      setVoiceError('Could not start the microphone. Tap the orb to try again.');
      setPhase('idle');
    }
  }, [prefs.lang, submitTurn]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const handleOrbTap = () => {
    if (phase === 'speaking') {
      // Barge-in: interrupt AI speech and start listening right away
      stopSpeaking();
      startListening();
      return;
    }
    if (phase === 'listening') {
      const captured = latestTranscriptRef.current.trim();
      if (captured) {
        manuallyStoppedRef.current = false;
        try {
          recRef.current?.stop();
        } catch {
          // Ignore
        }
      } else {
        stopListening();
        setPhase('idle');
      }
      return;
    }
    if (phase === 'thinking' || busy) return;
    startListening();
  };

  const handleFallbackSend = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = textFallback.trim();
    if (!txt || phase === 'thinking') return;
    setTextFallback('');
    manuallyStoppedRef.current = true;
    stopListening();
    void submitTurn(txt);
  };

  const handleClose = () => {
    stopAllAudio();
    onClose();
  };

  const statusText =
    phase === 'listening'
      ? 'Listening… speak naturally'
      : phase === 'thinking' || busy
        ? `Thinking with ${engineLabel}…`
        : phase === 'speaking'
          ? 'Speaking — tap orb to interrupt'
          : recSupported
            ? 'Ready — tap the orb to talk'
            : 'Mic unavailable — type below to hear replies';

  const filteredVoices = voices
    .filter((v) => v.lang.toLowerCase().startsWith(prefs.lang.split('-')[0]) || v.lang.toLowerCase().startsWith('en'))
    .slice(0, 20);
  const voiceOptions = filteredVoices.length > 0 ? filteredVoices : voices.slice(0, 20);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="voice-chat-title"
      className="pr-dialog"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) handleClose();
      }}
    >
      <div className="pr-panel overflow-hidden border border-line-strong bg-surface p-4 sm:p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-primary">
              Voice Chat · {engineLabel} · {engineBadge}
            </p>
            <h2 id="voice-chat-title" className="pr-heading text-base font-bold text-ink sm:text-lg">
              Talk Hands-Free
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              aria-expanded={showSettings}
              aria-label="Voice settings"
              className={`pr-btn-radius inline-flex h-10 w-10 items-center justify-center border transition-colors cursor-pointer ${
                showSettings
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-line bg-canvas text-ink-secondary hover:text-ink'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close voice chat"
              className="pr-btn-radius inline-flex h-10 w-10 items-center justify-center border border-line bg-canvas text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Collapsible Voice Settings */}
        {showSettings && (
          <div className="pr-card bg-canvas p-3 space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="space-y-1 text-ink-secondary">
                <span className="font-medium">Language &amp; Accent</span>
                <select
                  value={prefs.lang}
                  onChange={(e) => updatePrefs({ lang: e.target.value as VoiceLang, voiceURI: '' })}
                  className="pr-control w-full px-2.5 py-2 text-xs"
                >
                  {VOICE_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-surface text-ink">
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-ink-secondary">
                <span className="font-medium">Voice</span>
                <select
                  value={prefs.voiceURI}
                  onChange={(e) => updatePrefs({ voiceURI: e.target.value })}
                  disabled={!ttsSupported || voiceOptions.length === 0}
                  className="pr-control w-full px-2.5 py-2 text-xs disabled:opacity-50"
                >
                  <option value="" className="bg-surface text-ink">
                    Auto (Best match)
                  </option>
                  {voiceOptions.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI} className="bg-surface text-ink">
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-ink-secondary font-medium">Speed:</span>
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => updatePrefs({ rate: spd })}
                    className={`pr-pill border px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                      prefs.rate === spd
                        ? 'border-primary bg-primary text-primary-ink font-semibold'
                        : 'border-line bg-surface text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              {ttsSupported && (
                <button
                  type="button"
                  onClick={() =>
                    speakText({
                      text: 'Hi! Voice chat is ready whenever you want to plan your day or practice.',
                      prefs,
                    })
                  }
                  className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-primary cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Test Voice
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-ink-secondary">
                <input
                  type="checkbox"
                  checked={prefs.handsFree}
                  onChange={(e) => updatePrefs({ handsFree: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
                <span>Keep listening after AI finishes (hands-free)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-ink-secondary">
                <input
                  type="checkbox"
                  checked={prefs.autoSpeak}
                  onChange={(e) => updatePrefs({ autoSpeak: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
                <span>Auto-read replies in text chat</span>
              </label>
            </div>
          </div>
        )}

        {/* Center Voice Orb */}
        <div className="flex flex-col items-center justify-center py-3 gap-3 text-center">
          <div className="relative flex items-center justify-center">
            {(phase === 'listening' || phase === 'speaking') && (
              <span
                aria-hidden="true"
                className={`absolute inset-0 rounded-full voice-pulse-ring ${
                  phase === 'listening' ? 'bg-alert/25' : 'bg-primary/25'
                }`}
              />
            )}
            <button
              type="button"
              onClick={handleOrbTap}
              aria-label={
                phase === 'listening'
                  ? 'Stop listening and send'
                  : phase === 'speaking'
                    ? 'Interrupt AI and speak'
                    : 'Start talking'
              }
              className={`relative inline-flex h-28 w-28 items-center justify-center rounded-full border-2 transition-transform active:scale-95 cursor-pointer ${
                phase === 'listening'
                  ? 'border-alert bg-alert text-alert-ink shadow-lg'
                  : phase === 'speaking'
                    ? 'border-primary bg-primary text-primary-ink shadow-lg'
                    : phase === 'thinking' || busy
                      ? 'border-primary/60 bg-primary-soft text-primary'
                      : 'border-primary/50 bg-primary-soft text-primary hover:bg-primary hover:text-primary-ink'
              }`}
            >
              {phase === 'thinking' || busy ? (
                <Loader2 className="h-10 w-10 animate-spin" aria-hidden="true" />
              ) : phase === 'listening' ? (
                <Mic className="h-10 w-10" aria-hidden="true" />
              ) : phase === 'speaking' ? (
                <Volume2 className="h-10 w-10" aria-hidden="true" />
              ) : recSupported ? (
                <Mic className="h-10 w-10" aria-hidden="true" />
              ) : (
                <Sparkles className="h-10 w-10" aria-hidden="true" />
              )}
            </button>
          </div>

          <p
            aria-live="polite"
            className="text-xs font-semibold text-ink-secondary"
          >
            {statusText}
          </p>

          {/* Animated Wave Bars when speaking/listening */}
          {(phase === 'listening' || phase === 'speaking') && (
            <div className="flex items-center gap-1 h-5" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className={`voice-wave-bar w-1 rounded-full ${
                    phase === 'listening' ? 'bg-alert' : 'bg-primary'
                  }`}
                  style={{ animationDelay: `${i * 0.12}s` }}
                />
              ))}
            </div>
          )}
        </div>

        {voiceError && (
          <p role="alert" className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
            {voiceError}
          </p>
        )}

        {/* Live Captions */}
        <div className="pr-card bg-canvas p-3 space-y-2 max-h-40 overflow-y-auto pr-scroll-subtle text-xs">
          {liveCaption ? (
            <p className="text-ink">
              <span className="font-semibold text-primary">You: </span>
              {liveCaption}
            </p>
          ) : (
            <p className="text-ink-muted">
              Try saying: “Plan my day”, “Quiz me on weak topics”, or “Log 45 minutes”.
            </p>
          )}
          {spokenReply && (
            <div className="border-t border-line pt-2 text-ink-secondary leading-relaxed">
              <span className="font-semibold text-ink">AI: </span>
              <span>{cleanTextForSpeech(spokenReply, 420)}</span>
            </div>
          )}
        </div>

        {/* Quiet-room text input fallback */}
        <form onSubmit={handleFallbackSend} className="flex items-center gap-2">
          <input
            type="text"
            value={textFallback}
            onChange={(e) => setTextFallback(e.target.value)}
            aria-label="Or type a message in voice chat"
            placeholder="In a quiet room? Type here instead…"
            className="pr-control h-11 flex-1 px-3 text-xs"
          />
          <button
            type="submit"
            disabled={!textFallback.trim() || phase === 'thinking' || busy}
            aria-label="Send message"
            className="pr-btn-radius inline-flex h-11 w-11 shrink-0 items-center justify-center border border-primary bg-primary text-primary-ink disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>

        {/* Bottom Call Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (!muted) stopSpeaking();
                setMuted((m) => !m);
              }}
              aria-pressed={muted}
              className={`pr-btn-radius inline-flex items-center gap-1.5 border px-3 py-2 text-xs font-medium cursor-pointer ${
                muted
                  ? 'border-boards bg-boards-soft text-boards'
                  : 'border-line bg-canvas text-ink-secondary hover:text-ink'
              }`}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{muted ? 'Muted' : 'Audio On'}</span>
            </button>

            {phase === 'speaking' ? (
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setPhase('idle');
                }}
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink hover:border-alert cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Stop Speech</span>
              </button>
            ) : phase === 'listening' ? (
              <button
                type="button"
                onClick={() => {
                  stopListening();
                  setPhase('idle');
                }}
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-alert bg-alert-soft px-3 py-2 text-xs font-medium text-alert cursor-pointer"
              >
                <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pause Mic</span>
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-alert/50 bg-alert-soft px-3.5 py-2 text-xs font-semibold text-alert hover:opacity-90 cursor-pointer"
          >
            <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>End Voice Chat</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
