import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { AiProposedAction } from '../types/study';
import {
  getActionDestination,
  loadAiThreads,
  saveAiThreads,
} from '../utils/aiChatStorage';
import { getActiveAiInfo } from '../utils/localCatchUp';
import { loadOpenJarvisConfig, saveOpenJarvisConfig, sendOpenJarvisChat } from '../utils/openJarvis';
import { runLocalCoach } from '../utils/localCoach';
import { loadLocalCustomNotes } from '../utils/notebookEngine';
import { streamWebEdgeChat, subscribeWebEdge } from '../utils/webEdgeAI';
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

const QUICK_PROMPTS = [
  'Plan my day calmly',
  'Quiz me on weak topics',
  'Check what needs attention',
];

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
  const [lastPrompt, setLastPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [replyEngine, setReplyEngine] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actions, setActions] = useState<AiProposedAction[]>([]);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());

  const ws = state.settings.workspace;
  const aiLabel = ws.navLabels.ai || 'AI';
  const workspaceContext = useCompactAiContext();

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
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
      setBusy(false);
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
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
    rec.lang = 'en-US';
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

  const runPrompt = async (rawText: string, forceProvider?: 'local-coach') => {
    const text = rawText.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    setReply(null);
    setReplyEngine(null);
    setActions([]);
    setLastPrompt(text);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const threads = loadAiThreads();
      const activeThread = threads[0];
      const history = (activeThread?.messages ?? []).slice(-8);
      const ojConfig = loadOpenJarvisConfig();
      const provider = forceProvider || ojConfig.provider;
      let replyText = 'Done.';
      let proposed: AiProposedAction[] = [];
      let sources: Array<{ url: string; title?: string }> = [];

      if (provider === 'local-coach') {
        const res = runLocalCoach({
          prompt: text,
          mode: 'general',
          state,
          selectedDate,
          localNotes: loadLocalCustomNotes(),
        });
        replyText = res.reply;
        proposed = res.actions;
        setReplyEngine('Local Coach');
      } else if (provider === 'browser-edge') {
        const res = await streamWebEdgeChat({
          systemPrompt: `You are an on-device assistant inside Productive Registry. Be concise and practical. Context: ${JSON.stringify(workspaceContext).slice(0, 2200)}`,
          history: history.map((m) => ({ role: m.role, content: m.content })),
          prompt: text,
          signal: controller.signal,
        });
        replyText = res.reply;
        setReplyEngine('On-Device AI');
      } else if (provider === 'openjarvis') {
        const res = await sendOpenJarvisChat({
          baseUrl: ojConfig.baseUrl,
          model: ojConfig.model,
          systemPrompt: `You are a local assistant inside Productive Registry. Be concise and practical. Workspace context JSON: ${JSON.stringify(workspaceContext).slice(0, 6000)}`,
          messages: [
            ...history.map((m) => ({ role: m.role, content: m.content })),
            { role: 'user', content: text },
          ],
          signal: controller.signal,
        });
        replyText = res.reply;
        setReplyEngine('Local Server');
      } else {
        const res = runLocalCoach({
          prompt: text,
          mode: 'general',
          state,
          selectedDate,
          localNotes: loadLocalCustomNotes(),
        });
        replyText = res.reply;
        proposed = res.actions;
        setReplyEngine('Local Coach');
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
                  provider,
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPrompt(prompt);
  };

  const handleSwitchToLocalCoach = () => {
    const cfg = loadOpenJarvisConfig();
    saveOpenJarvisConfig({ ...cfg, provider: 'local-coach' });
    setActiveAi(getActiveAiInfo());
    if (lastPrompt) {
      void runPrompt(lastPrompt, 'local-coach');
    } else {
      setError(null);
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
      <div className="pr-panel p-4 sm:p-5 space-y-3.5">
        <div className="mx-auto -mt-1 mb-1 h-1.5 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="pr-heading-sm flex items-center gap-2 text-sm font-bold text-ink">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Ask {aiLabel}</span>
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-muted">
              <Cpu className="h-3 w-3" aria-hidden="true" />
              <span>Using {activeAi.shortLabel}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick AI"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer sm:h-8 sm:w-8 sm:rounded-lg"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleVoice}
            aria-label={listening ? 'Stop voice input' : 'Speak a question'}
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
                : 'Ask a question, plan today, or log a session…'
            }
            className="pr-control h-10 flex-1 px-3 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !prompt.trim()}
            aria-label="Send question"
            className="pr-btn-radius inline-flex h-10 items-center justify-center gap-1 border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </form>

        {!reply && !error && !busy && (
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_PROMPTS.map((q) => (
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
        )}

        {error && (
          <div className="pr-card border-alert/40 bg-alert-soft p-3 text-xs text-alert space-y-2">
            <p className="leading-relaxed">{error}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSwitchToLocalCoach}
                className="pr-btn-radius min-h-[34px] border border-primary bg-primary px-3 py-1 text-xs font-semibold text-primary-ink cursor-pointer"
              >
                Use Local Coach &amp; retry
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('ai');
                  onClose();
                }}
                className="pr-btn-radius min-h-[34px] border border-line bg-surface px-3 py-1 text-xs font-medium text-ink cursor-pointer"
              >
                Choose AI engine
              </button>
            </div>
          </div>
        )}

        {reply && (
          <div className="rounded-2xl bg-surface-muted/55 p-4 space-y-2.5 text-sm">
            {replyEngine && (
              <p className="text-[11px] font-medium text-ink-muted">
                Answered by {replyEngine}
              </p>
            )}
            <SimpleMarkdown content={reply} className="text-ink" />
            {actions.length > 0 && (
              <div className="space-y-1.5 border-t border-line pt-2.5">
                {actions.map((act) => {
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
                            onClick={() => handleDecision(act, 'apply')}
                            className="pr-btn-radius inline-flex min-h-[30px] items-center gap-1 border border-primary bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-ink cursor-pointer"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" /> Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(act, 'dismiss')}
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
        )}

        <div className="flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-ink-muted">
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
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>
    </dialog>
  );
}
