import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import {
  askOpenJarvis,
  GeneratedGrillCard,
  generateGrillCardsWithJarvis,
  OpenJarvisChatMessage,
  testOpenJarvisConnection,
} from '../utils/openJarvis';

type ModalTab = 'chat' | 'cards' | 'settings';

export function JarvisModal() {
  const {
    jarvisOpen,
    setJarvisOpen,
    jarvisConfig,
    updateJarvisConfig,
    state,
    activeLog,
    selectedDate,
    addGrillCard,
    showToast,
  } = useStudy();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const ws = state.settings.workspace;

  const [tab, setTab] = useState<ModalTab>('chat');
  const [messages, setMessages] = useState<OpenJarvisChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Card generator state
  const [cardTopic, setCardTopic] = useState('');
  const [cardCount, setCardCount] = useState(3);
  const [generating, setGenerating] = useState(false);
  const [generatedCards, setGeneratedCards] = useState<GeneratedGrillCard[]>([]);
  const [addedIndexes, setAddedIndexes] = useState<Record<number, boolean>>({});
  const [cardError, setCardError] = useState<string | null>(null);

  // Connection check state
  const [testing, setTesting] = useState(false);
  const [connStatus, setConnStatus] = useState<'idle' | 'ok' | 'error'>('idle');
  const [connMessage, setConnMessage] = useState<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (jarvisOpen && !dialog.open) {
      dialog.showModal();
    } else if (!jarvisOpen && dialog.open) {
      dialog.close();
    }
  }, [jarvisOpen]);

  if (!jarvisOpen) return null;

  const quickPrompts = [
    {
      label: 'Morning briefing',
      text: 'Give me a crisp 3-bullet briefing for today based on my live snapshot, prioritizing my highest-leverage action.',
    },
    {
      label: 'Low-energy MVD plan',
      text: 'I have low energy today. Give me a calm, realistic Minimum Viable Day plan to protect my streak.',
    },
    {
      label: 'Check balance & drift',
      text: `Check my 24h budget, ${ws.sessionPlural} vs checks, and ${ws.techLabel} usage. Flag any drift and one fix.`,
    },
    {
      label: `Review open ${ws.errorLogTitle}`,
      text: `Summarize my open "${ws.errorLogTitle}" items and give me 2 concrete drills to eliminate repeat mistakes.`,
    },
  ];

  const handleTestConnection = async () => {
    setTesting(true);
    setConnStatus('idle');
    setConnMessage('');
    const res = await testOpenJarvisConnection(jarvisConfig);
    setTesting(false);
    if (res.ok) {
      setConnStatus('ok');
      setAvailableModels(res.models);
      setConnMessage(
        res.models.length
          ? `Connected · ${res.models.length} model${res.models.length === 1 ? '' : 's'} detected`
          : 'Connected to OpenJarvis'
      );
      if (!jarvisConfig.model && res.models[0]) {
        updateJarvisConfig({ model: res.models[0] });
      }
    } else {
      setConnStatus('error');
      setConnMessage(res.error || 'Connection failed.');
    }
  };

  const handleSendPrompt = async (promptOverride?: string) => {
    const text = (promptOverride ?? draft).trim();
    if (!text || sending) return;
    setChatError(null);
    const nextHistory: OpenJarvisChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(nextHistory);
    if (!promptOverride) setDraft('');
    setSending(true);
    const res = await askOpenJarvis(text, state, activeLog, selectedDate, messages);
    setSending(false);
    if (res.ok && res.reply) {
      setMessages([...nextHistory, { role: 'assistant', content: res.reply }]);
      setConnStatus('ok');
    } else {
      setChatError(res.error || 'Could not reach OpenJarvis.');
      setConnStatus('error');
    }
  };

  const handleGenerateCards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (generating) return;
    setCardError(null);
    setAddedIndexes({});
    setGenerating(true);
    const res = await generateGrillCardsWithJarvis(
      cardTopic,
      cardCount,
      state,
      activeLog,
      selectedDate
    );
    setGenerating(false);
    if (res.ok) {
      setGeneratedCards(res.cards);
      setConnStatus('ok');
    } else {
      setCardError(res.error || 'Could not generate cards.');
      setConnStatus('error');
    }
  };

  const handleAddCard = (card: GeneratedGrillCard, idx: number) => {
    addGrillCard(card);
    setAddedIndexes((prev) => ({ ...prev, [idx]: true }));
    showToast(`Added card to ${ws.navLabels.grill}.`, 'success');
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={() => setJarvisOpen(false)}
      onClick={(e) => {
        if (e.target === dialogRef.current) setJarvisOpen(false);
      }}
      className="fixed inset-0 m-auto max-h-[90vh] w-[min(94vw,640px)] overflow-hidden border border-line-strong bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-[2px] pr-panel"
    >
      <div className="flex max-h-[90vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="pr-btn-radius inline-flex h-8 w-8 shrink-0 items-center justify-center border border-primary/40 bg-primary-soft text-primary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="pr-heading truncate text-sm font-bold text-ink">
                OpenJarvis Local AI
              </h2>
              <p className="truncate font-mono text-[10px] text-ink-muted">
                {jarvisConfig.endpoint}
                {jarvisConfig.model ? ` · ${jarvisConfig.model}` : ' · server default model'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setJarvisOpen(false)}
            aria-label="Close OpenJarvis modal"
            className="pr-btn-radius inline-flex h-8 w-8 items-center justify-center border border-line bg-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-navigation */}
        <div className="flex items-center gap-1 border-b border-line bg-canvas/60 px-4 py-2">
          {(
            [
              { id: 'chat', label: 'Coach Chat' },
              { id: 'cards', label: `Generate ${ws.navLabels.grill}` },
              { id: 'settings', label: 'Connection' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`pr-btn-radius inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.06em] transition-colors cursor-pointer ${
                tab === item.id
                  ? 'border-primary bg-primary font-bold text-primary-ink'
                  : 'border-transparent text-ink-secondary hover:bg-surface hover:text-ink'
              }`}
            >
              {item.id === 'settings' && <Settings className="h-3 w-3" aria-hidden="true" />}
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'chat' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp.label}
                    type="button"
                    disabled={sending}
                    onClick={() => handleSendPrompt(qp.text)}
                    className="pr-pill border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-primary hover:text-primary disabled:opacity-50 cursor-pointer"
                  >
                    {qp.label}
                  </button>
                ))}
              </div>

              {messages.length === 0 ? (
                <div className="pr-card border-dashed bg-canvas/50 p-4 text-xs text-ink-muted">
                  Ask your local OpenJarvis instance for a morning briefing, MVD rescue plan, or
                  drift check. Your active snapshot ({selectedDate}) is sent strictly to{' '}
                  <span className="font-mono text-ink">{jarvisConfig.endpoint}</span>.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`pr-card px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === 'user'
                          ? 'ml-8 border-primary/40 bg-primary-soft text-ink'
                          : 'mr-6 bg-canvas text-ink'
                      }`}
                    >
                      <span className="mb-1 block font-mono text-[9px] uppercase tracking-[0.08em] text-ink-muted">
                        {m.role === 'user' ? 'You' : 'OpenJarvis'}
                      </span>
                      {m.content}
                    </div>
                  ))}
                </div>
              )}

              {chatError && (
                <div
                  role="alert"
                  className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert"
                >
                  {chatError}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendPrompt();
                }}
                className="flex flex-col gap-2 pt-1"
              >
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendPrompt();
                    }
                  }}
                  rows={2}
                  placeholder="Ask Jarvis about today’s plan, balance, or next step…"
                  className="pr-control w-full resize-none px-3 py-2 text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setChatError(null);
                    }}
                    disabled={messages.length === 0}
                    className="pr-btn-radius inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] text-ink-muted hover:text-ink disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" /> Clear
                  </button>
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
                  >
                    {sending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Send
                  </button>
                </div>
              </form>
            </div>
          )}

          {tab === 'cards' && (
            <div className="space-y-4">
              <form onSubmit={handleGenerateCards} className="space-y-3">
                <p className="text-xs text-ink-secondary">
                  Generate active-recall cards from your OpenJarvis model and add the ones you like
                  directly into <span className="font-semibold text-ink">{ws.navLabels.grill}</span>.
                </p>
                <div className="grid gap-2.5 sm:grid-cols-[1fr_100px]">
                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                      Topic / Focus (optional)
                    </span>
                    <input
                      value={cardTopic}
                      onChange={(e) => setCardTopic(e.target.value)}
                      placeholder="Leave blank to use pending items & open errors"
                      className="pr-control w-full px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                      Count
                    </span>
                    <select
                      value={cardCount}
                      onChange={(e) => setCardCount(Number(e.target.value))}
                      className="pr-control w-full px-2.5 py-2 text-xs"
                    >
                      {[2, 3, 5, 8].map((n) => (
                        <option key={n} value={n}>
                          {n} cards
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={generating}
                  className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {generating ? 'Generating…' : 'Generate Cards'}
                </button>
              </form>

              {cardError && (
                <div
                  role="alert"
                  className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert"
                >
                  {cardError}
                </div>
              )}

              {generatedCards.length > 0 && (
                <div className="space-y-2.5">
                  {generatedCards.map((card, idx) => {
                    const added = Boolean(addedIndexes[idx]);
                    return (
                      <div key={idx} className="pr-card bg-canvas/60 p-3.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                            <span className="pr-pill border border-line bg-surface px-2 py-0.5 text-ink-secondary">
                              {card.subject}
                            </span>
                            <span className="pr-pill border border-line bg-surface px-2 py-0.5 text-ink-muted">
                              {card.chapter}
                            </span>
                            <span className="pr-pill border border-line bg-surface px-2 py-0.5 text-ink-muted">
                              {card.level}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={added}
                            onClick={() => handleAddCard(card, idx)}
                            className={`pr-btn-radius inline-flex shrink-0 items-center gap-1 border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                              added
                                ? 'border-recovery/40 bg-recovery-soft text-recovery'
                                : 'border-primary bg-primary-soft text-primary hover:bg-primary hover:text-primary-ink'
                            }`}
                          >
                            {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {added ? 'Added' : 'Add'}
                          </button>
                        </div>
                        <p className="text-xs font-semibold text-ink">{card.question}</p>
                        <p className="text-xs text-ink-secondary">{card.answer}</p>
                        {card.formulaCue && (
                          <p className="font-mono text-[11px] text-ink-muted">
                            Cue: {card.formulaCue}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'settings' && (
            <div className="space-y-3.5">
              <p className="text-xs text-ink-secondary">
                Server settings are stored strictly in this browser’s local storage and are{' '}
                <strong className="text-ink">excluded</strong> from exported JSON backups so tokens
                are never shared accidentally.
              </p>

              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                  OpenJarvis Endpoint URL
                </span>
                <input
                  type="url"
                  value={jarvisConfig.endpoint}
                  onChange={(e) => updateJarvisConfig({ endpoint: e.target.value })}
                  placeholder="http://localhost:8000"
                  className="pr-control w-full px-3 py-2 text-xs font-mono"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                  Model Override (optional)
                </span>
                <input
                  type="text"
                  value={jarvisConfig.model}
                  onChange={(e) => updateJarvisConfig({ model: e.target.value })}
                  placeholder="Leave blank for server default"
                  className="pr-control w-full px-3 py-2 text-xs font-mono"
                />
                {availableModels.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {availableModels.slice(0, 6).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateJarvisConfig({ model: m })}
                        className="pr-pill border border-line bg-canvas px-2 py-0.5 font-mono text-[10px] text-ink-secondary hover:border-primary hover:text-primary cursor-pointer"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                  Bearer Token (optional)
                </span>
                <input
                  type="password"
                  value={jarvisConfig.apiKey}
                  onChange={(e) => updateJarvisConfig({ apiKey: e.target.value })}
                  placeholder="Only needed if OpenJarvis auth is enabled"
                  className="pr-control w-full px-3 py-2 text-xs font-mono"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTestConnection}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Test Connection
                </button>
                {connMessage && (
                  <span
                    className={`pr-pill px-2.5 py-1 text-[11px] font-medium ${
                      connStatus === 'ok'
                        ? 'bg-recovery-soft text-recovery'
                        : 'bg-alert-soft text-alert'
                    }`}
                  >
                    {connMessage}
                  </span>
                )}
              </div>

              <div className="pr-card bg-canvas/60 p-3 text-[11px] text-ink-muted space-y-1">
                <p>
                  <strong className="text-ink">Desktop:</strong> Run{' '}
                  <code className="font-mono text-ink">jarvis gui</code> or start the OpenJarvis API
                  server on <code className="font-mono text-ink">http://localhost:8000</code> with
                  CORS enabled for this site.
                </p>
                <p>
                  <strong className="text-ink">Mobile / HTTPS:</strong> Use an HTTPS tunnel (e.g.
                  Cloudflare Tunnel or Tailscale) to reach your computer’s OpenJarvis server.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
