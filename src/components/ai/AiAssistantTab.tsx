import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { AiProposedAction } from '../../types/study';
import {
  AiChatMessage,
  AssistantMode,
  clearAiChat,
  getActionDestination,
  loadAiChat,
  saveAiChat,
} from '../../utils/aiChatStorage';
import { SimpleMarkdown } from '../SimpleMarkdown';
import {
  downloadTextFile,
  getSpeechRecognitionCtor,
  SpeechRecognitionInstance,
  useCompactAiContext,
} from './shared';

const ASSISTANT_MODES: Array<{ id: AssistantMode; label: string; hint: string }> = [
  { id: 'general', label: 'General', hint: 'Balanced & practical' },
  { id: 'coach', label: 'Coach', hint: 'Priorities & daily plan' },
  { id: 'quiz', label: 'Quiz Me', hint: 'Active-recall tutoring' },
  { id: 'simple', label: 'Simple', hint: 'Plain everyday language' },
];

export function AiAssistantTab({
  briefingSignal,
  onBriefingConsumed,
}: {
  briefingSignal: number;
  onBriefingConsumed?: () => void;
}) {
  const { state, selectedDate, setActiveTab, showToast, applyProposedAction } = useStudy();
  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeCount = state.youtubeSources?.length ?? 0;
  const workspaceContext = useCompactAiContext();

  const [assistantMode, setAssistantMode] = useState<AssistantMode>('general');
  const [dryRun, setDryRun] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>(() => loadAiChat());
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastBriefingRef = useRef<number>(0);

  useEffect(() => {
    saveAiChat(messages);
  }, [messages]);

  useEffect(() => {
    const onSync = () => setMessages(loadAiChat());
    window.addEventListener('pr-ai-chat-updated', onSync);
    return () => window.removeEventListener('pr-ai-chat-updated', onSync);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, chatBusy]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, []);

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

  const sendMessage = async (overrideText?: string, forceMode?: AssistantMode, isRetry = false) => {
    const prompt = (overrideText ?? chatInput).trim();
    if (!prompt || chatBusy) return;

    const chosenMode = forceMode ?? assistantMode;
    setLastPrompt(prompt);

    const historySnapshot = isRetry ? messages.slice(0, -1) : messages;
    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
    };

    if (isRetry) {
      setMessages(historySnapshot);
    } else {
      setMessages((prev) => [...prev, userMsg]);
      if (!overrideText) setChatInput('');
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setChatBusy(true);

    try {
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
          workspaceContext,
          dryRun,
          assistantMode: chosenMode,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Could not reach AI.');

      const proposed: AiProposedAction[] = Array.isArray(data.proposedActions)
        ? data.proposedActions.map((a: AiProposedAction) => ({ ...a, status: 'pending' }))
        : [];

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply || 'Done.',
          actions: proposed,
          sources: Array.isArray(data.sources) ? data.sources : [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast('Response stopped.', 'info');
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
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
    setMessages((prev) =>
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
    setMessages((prev) =>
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
      `# ${ws.appName} — AI Notes (${selectedDate})`,
      '',
      ...messages.map((m) => `### ${m.role === 'user' ? 'You' : 'AI'}\n${m.content}\n`),
    ].join('\n');
    downloadTextFile(`ai-notes-${selectedDate}.md`, md, 'text/markdown');
    showToast('Exported chat as Markdown.', 'success');
  };

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="pr-panel flex min-h-[540px] flex-col p-4 lg:col-span-8">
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
              <span>{dryRun ? 'Preview Only' : 'Ask to Apply'}</span>
            </button>

            {messages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handleExportChat}
                  title="Export chat as Markdown"
                  className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span className="hidden sm:inline">Export</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMessages(clearAiChat());
                    showToast('Conversation cleared.', 'info');
                  }}
                  title="Clear conversation"
                  className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:text-alert cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto py-4 pr-1 max-h-[440px]">
          {messages.map((msg, idx) => {
            const pendingActions = (msg.actions ?? []).filter((a) => a.status === 'pending');
            const isLast = idx === messages.length - 1;
            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`pr-card max-w-[90%] px-3.5 py-2.5 text-sm ${
                    msg.role === 'user'
                      ? 'border-primary/40 bg-primary-soft text-ink'
                      : msg.error
                        ? 'border-alert/40 bg-alert-soft text-alert'
                        : 'border-line bg-canvas text-ink'
                  }`}
                >
                  {msg.role === 'assistant' && !msg.error ? (
                    <SimpleMarkdown content={msg.content} />
                  ) : (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  )}

                  {msg.error && isLast && lastPrompt && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(lastPrompt, assistantMode, true)}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-alert underline underline-offset-2 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" /> Retry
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
                      <button
                        type="button"
                        onClick={() => void copyText(`msg-${msg.id}`, msg.content, 'Reply copied.')}
                        className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{copiedKey === `msg-${msg.id}` ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {chatBusy && (
            <div className="flex items-center gap-2 px-1 text-xs text-ink-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>Thinking…</span>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="mt-auto flex items-end gap-2 border-t border-line pt-3"
        >
          <button
            type="button"
            onClick={handleVoiceToggle}
            aria-label={listening ? 'Stop voice capture' : 'Start voice input'}
            title={listening ? 'Stop listening' : 'Speak'}
            className={`pr-btn-radius inline-flex h-10 w-10 shrink-0 items-center justify-center border transition-colors cursor-pointer ${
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
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder={
              listening
                ? 'Listening… speak clearly'
                : 'Ask anything, or say: "Log my 90-min session with notes revised"'
            }
            className="pr-control min-h-[40px] flex-1 resize-none px-3 py-2 text-sm"
          />

          {chatBusy ? (
            <button
              type="button"
              onClick={stopGeneration}
              className="pr-btn-radius inline-flex h-10 shrink-0 items-center gap-1.5 border border-alert bg-alert-soft px-3.5 text-xs font-semibold text-alert cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" />
              <span className="hidden sm:inline">Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!chatInput.trim()}
              className="pr-btn-radius inline-flex h-10 shrink-0 items-center gap-1.5 border border-primary bg-primary px-4 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          )}
        </form>
      </div>

      <div className="space-y-4 lg:col-span-4">
        <div className="pr-panel p-4 space-y-3">
          <h3 className="pr-heading-sm text-sm font-bold text-ink">Quick Prompts</h3>
          <div className="space-y-2">
            {[
              {
                label: 'Plan a calm 3-block day from my backlog',
                prompt: 'Look at my backlog and suggest a calm 3-block plan for today.',
                mode: 'coach' as AssistantMode,
              },
              {
                label: `Log a 75m ${subjects[0]} session`,
                prompt: `Log a 75-minute ${subjects[0]} session on today's key topic with notes revised.`,
                mode: 'general' as AssistantMode,
              },
              {
                label: `Quiz me on weak ${subjects[0]} topics`,
                prompt: `Ask me 2 active-recall questions on my weakest pending topic in ${subjects[0]} and offer to save them as Grill Me flashcards.`,
                mode: 'quiz' as AssistantMode,
              },
              {
                label: 'Explain my next priority simply',
                prompt: 'Pick my single most urgent pending topic and explain its core idea in very simple everyday language.',
                mode: 'simple' as AssistantMode,
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setAssistantMode(item.mode);
                  void sendMessage(item.prompt, item.mode);
                }}
                disabled={chatBusy}
                className="pr-card flex w-full items-center justify-between gap-2 bg-canvas px-3 py-2.5 text-left text-xs text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer disabled:opacity-50"
              >
                <span>{item.label}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-ink-muted" />
              </button>
            ))}
          </div>
        </div>

        <div className="pr-panel p-4 space-y-2.5 text-xs text-ink-secondary">
          <h3 className="pr-heading-sm text-sm font-bold text-ink">Live Context</h3>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="pr-card bg-canvas p-2.5">
              <p className="text-base font-bold tabular-nums text-ink">
                {state.chapters.filter((c) => c.status !== 'Done').length}
              </p>
              <p className="text-[10px] text-ink-muted">Pending</p>
            </div>
            <div className="pr-card bg-canvas p-2.5">
              <p className="text-base font-bold tabular-nums text-ink">
                {state.errorLog.filter((e) => e.status === 'Revisit').length}
              </p>
              <p className="text-[10px] text-ink-muted">To Revisit</p>
            </div>
            <div className="pr-card bg-canvas p-2.5">
              <p className="text-base font-bold tabular-nums text-ink">{youtubeCount}</p>
              <p className="text-[10px] text-ink-muted">Videos</p>
            </div>
          </div>
          <p className="text-ink-muted leading-relaxed">
            Press{' '}
            <kbd className="rounded border border-line bg-surface-muted px-1 py-0.5 font-mono text-[10px]">
              Ctrl/Cmd + J
            </kbd>{' '}
            from any tab for quick voice or text help.
          </p>
        </div>
      </div>
    </section>
  );
}
