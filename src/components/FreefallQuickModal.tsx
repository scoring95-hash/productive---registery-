import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { AiProposedAction } from '../types/study';
import {
  getActionDestination,
  loadAiThreads,
  saveAiThreads,
} from '../utils/aiChatStorage';
import { loadOpenJarvisConfig, sendOpenJarvisChat } from '../utils/openJarvis';
import { runLocalCoach } from '../utils/localCoach';
import { loadLocalCustomNotes } from '../utils/notebookEngine';
import {
  isSpeechSynthesisSupported,
  loadVoicePrefs,
  speakText,
  stopSpeaking,
} from '../utils/voiceChat';
import { streamWebEdgeChat } from '../utils/webEdgeAI';
import { SimpleMarkdown } from './SimpleMarkdown';
import {
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
  useCompactAiContext,
} from './ai/shared';

interface FreefallQuickModalProps {
  open: boolean;
  onClose: () => void;
}

export function FreefallQuickModal({ open, onClose }: FreefallQuickModalProps) {
  const {
    state,
    selectedDate,
    setActiveTab,
    applyProposedAction,
    showToast,
  } = useStudy();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actions, setActions] = useState<AiProposedAction[]>([]);
  const ttsSupported = isSpeechSynthesisSupported();

  const ws = state.settings.workspace;
  const aiLabel = ws.navLabels.ai || 'AI';
  const workspaceContext = useCompactAiContext();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else if (!open && dialog.open) {
      abortRef.current?.abort();
      abortRef.current = null;
      stopSpeaking();
      setSpeaking(false);
      setBusy(false);
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopSpeaking();
      try {
        recRef.current?.stop();
      } catch {
        // Ignore teardown
      }
    };
  }, []);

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
    const rec = new SpeechRec();
    rec.lang = loadVoicePrefs().lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript?.trim();
      if (text) setPrompt((prev) => (prev ? `${prev} ${text}` : text));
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
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    setReply(null);
    setActions([]);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const threads = loadAiThreads();
      const activeThread = threads[0];
      const history = (activeThread?.messages ?? []).slice(-8);
      const ojConfig = loadOpenJarvisConfig();
      let replyText = 'Done.';
      let proposed: AiProposedAction[] = [];
      let sources: Array<{ url: string; title?: string }> = [];

      if (ojConfig.provider === 'local-coach') {
        const res = runLocalCoach({
          prompt: text,
          mode: 'general',
          state,
          selectedDate,
          localNotes: loadLocalCustomNotes(),
        });
        replyText = res.reply;
        proposed = res.actions;
      } else if (ojConfig.provider === 'browser-edge') {
        const res = await streamWebEdgeChat({
          systemPrompt: `You are Gemma running on-device inside Productive Registry. Be concise and practical. Context: ${JSON.stringify(workspaceContext).slice(0, 2200)}`,
          history: history.map((m) => ({ role: m.role, content: m.content })),
          prompt: text,
          signal: controller.signal,
        });
        replyText = res.reply;
      } else if (ojConfig.provider === 'openjarvis') {
        const res = await sendOpenJarvisChat({
          baseUrl: ojConfig.baseUrl,
          model: ojConfig.model,
          systemPrompt: `You are OpenJarvis, a local-first assistant inside Productive Registry. Be concise and practical. Workspace context JSON: ${JSON.stringify(workspaceContext).slice(0, 6000)}`,
          messages: [
            ...history.map((m) => ({ role: m.role, content: m.content })),
            { role: 'user', content: text },
          ],
          signal: controller.signal,
        });
        replyText = res.reply;
      } else {
        const resp = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: text,
            assistantMode: 'general',
            history: history.map((m) => ({ role: m.role, content: m.content })),
            workspaceContext,
            dryRun: false,
          }),
        });
        const contentType = resp.headers.get('content-type') || '';
        const data = contentType.includes('application/json') ? await resp.json() : null;
        if (!resp.ok || !data) {
          throw new Error(
            data?.error ||
              'Cloud Gemini is not set up on this host. Switch to Local Coach (instant & free) inside the AI tab.'
          );
        }

        proposed = Array.isArray(data.proposedActions)
          ? data.proposedActions.map((a: AiProposedAction) => ({ ...a, status: 'pending' }))
          : [];
        replyText = data.reply || 'Done.';
        sources = Array.isArray(data.sources) ? data.sources : [];
      }

      setReply(replyText);
      setActions(proposed);
      setPrompt('');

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
                  provider: ojConfig.provider,
                  content: replyText,
                  actions: proposed,
                  sources,
                  createdAt: now,
                },
              ],
            }
      );
      saveAiThreads(updatedThreads);
      window.dispatchEvent(new Event('pr-ai-chat-updated'));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  };

  const handleDecision = (act: AiProposedAction, decision: 'apply' | 'dismiss') => {
    if (decision === 'apply') applyProposedAction(act);
    setActions((prev) =>
      prev.map((a) =>
        a.id === act.id
          ? { ...a, status: decision === 'apply' ? 'applied' : 'dismissed' }
          : a
      )
    );
  };

  return (
    <dialog
      ref={dialogRef}
      className="pr-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="pr-panel p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              Ask {aiLabel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick AI"
            className="pr-btn-radius inline-flex h-7 w-7 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleVoice}
            aria-label={listening ? 'Stop voice input' : 'Speak a command'}
            className={`pr-btn-radius inline-flex h-9 w-9 shrink-0 items-center justify-center border cursor-pointer ${
              listening
                ? 'border-alert bg-alert text-alert-ink'
                : 'border-line bg-surface-muted/60 text-ink-secondary hover:text-ink'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            ref={inputRef}
            aria-label="Ask AI or speak a command"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              listening
                ? 'Listening…'
                : 'Ask, log a session, create flashcards, or plan today…'
            }
            className="pr-control h-10 flex-1 px-3 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !prompt.trim()}
            aria-label="Send quick command"
            className="pr-btn-radius inline-flex h-10 items-center gap-1 border border-primary bg-primary px-3 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          </button>
        </form>

        {error && (
          <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
            {error}
          </p>
        )}

        {reply && (
          <div className="pr-card bg-canvas p-3 space-y-2.5 text-sm">
            {ttsSupported && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (speaking) {
                      stopSpeaking();
                      setSpeaking(false);
                      return;
                    }
                    speakText({
                      text: reply,
                      prefs: loadVoicePrefs(),
                      onStart: () => setSpeaking(true),
                      onEnd: () => setSpeaking(false),
                      onError: () => setSpeaking(false),
                    });
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  {speaking ? (
                    <>
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Listen</span>
                    </>
                  )}
                </button>
              </div>
            )}
            <SimpleMarkdown content={reply} className="text-ink" />
            {actions.length > 0 && (
              <div className="space-y-1.5 border-t border-line pt-2">
                {actions.map((act) => {
                  const dest = getActionDestination(act.name);
                  return (
                    <div
                      key={act.id}
                      className="pr-control flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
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
                          <CheckCircle2 className="h-3.5 w-3.5" /> Applied · {dest.label}
                        </button>
                      ) : act.status === 'dismissed' ? (
                        <span className="text-ink-muted">Skipped</span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDecision(act, 'apply')}
                            className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-ink cursor-pointer"
                          >
                            <Check className="h-3 w-3" /> Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(act, 'dismiss')}
                            className="pr-btn-radius border border-line px-2 py-0.5 text-[11px] text-ink-secondary cursor-pointer"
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
        )}

        <div className="flex items-center justify-between text-[11px] text-ink-muted">
          <span>Saved in your {aiLabel} chat history</span>
          <button
            type="button"
            onClick={() => {
              setActiveTab('ai');
              onClose();
            }}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
          >
            <span>Open {aiLabel}</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    </dialog>
  );
}
