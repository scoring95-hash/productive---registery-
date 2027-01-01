import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  PlugZap,
  Send,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadLocalCustomNotes } from '../../utils/notebookEngine';
import {
  buildShellSafeJarvisAskCommand,
  DEFAULT_LITERT_LM_URL,
  DEFAULT_OLLAMA_URL,
  DEFAULT_OPENJARVIS_URL,
  detectAddressSpace,
  loadOpenJarvisConfig,
  OpenJarvisProbeResult,
  probeOpenJarvis,
  saveOpenJarvisConfig,
  sendOpenJarvisChat,
} from '../../utils/openJarvis';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { buildUnifiedContextMarkdown, downloadTextFile } from './shared';
import { WebEdgePanel } from './WebEdgePanel';

const OJ_INSTALL_MAC_LINUX =
  'curl -fsSL https://open-jarvis.github.io/OpenJarvis/install.sh | bash';
const OJ_INSTALL_WIN =
  'irm https://open-jarvis.github.io/OpenJarvis/install.ps1 | iex';
const LITERT_SERVE_CMD = 'pip install litert-lm && litert-lm serve';
const OJ_COMMANDS = [
  { label: 'Check setup and local models', cmd: 'jarvis doctor' },
  { label: 'Launch desktop window', cmd: 'jarvis gui' },
  { label: 'Start local server', cmd: 'jarvis serve' },
  { label: 'Create a fresh morning digest', cmd: 'jarvis digest --fresh' },
];
const FREEFALL_INSTALL_CMD =
  'curl -fsSL https://walidboulanouar.github.io/freefall/install.sh | sh';

const SERVER_PRESETS = [
  { id: 'openjarvis', label: 'OpenJarvis', url: DEFAULT_OPENJARVIS_URL },
  { id: 'ollama', label: 'Ollama', url: DEFAULT_OLLAMA_URL },
  { id: 'litert', label: 'LiteRT-LM', url: DEFAULT_LITERT_LM_URL },
];

export function DesktopAppTab({
  onOpenAssistant,
}: {
  onOpenAssistant?: () => void;
}) {
  const { state, selectedDate, activeLog, showToast } = useStudy();
  const ws = state.settings.workspace;
  const youtubeSources = state.youtubeSources ?? [];
  const localNotes = useMemo(() => loadLocalCustomNotes(), [state.youtubeSources?.length]);

  const initialCfg = useMemo(() => loadOpenJarvisConfig(), []);
  const [baseUrl, setBaseUrl] = useState(initialCfg.baseUrl);
  const [selectedModel, setSelectedModel] = useState(initialCfg.model);
  const [isDefaultProvider, setIsDefaultProvider] = useState(
    initialCfg.provider === 'openjarvis'
  );

  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<OpenJarvisProbeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Study pack export toggles (inside Advanced)
  const [incRoadmap, setIncRoadmap] = useState(true);
  const [incErrors, setIncErrors] = useState(true);
  const [incYouTube, setIncYouTube] = useState(true);
  const [incNotes, setIncNotes] = useState(true);
  const [incSessions, setIncSessions] = useState(true);

  // Quick test prompt
  const [testPrompt, setTestPrompt] = useState(
    'Give me a calm 3-step plan from my pending topics and recent notes.'
  );
  const [testBusy, setTestBusy] = useState(false);
  const [testReply, setTestReply] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const addressSpace = detectAddressSpace(baseUrl);

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed.', 'warning');
    }
  };

  const persistConfig = (nextUrl: string, nextModel: string, useAsDefault: boolean) => {
    saveOpenJarvisConfig({
      baseUrl: nextUrl,
      model: nextModel,
      provider: useAsDefault ? 'openjarvis' : 'local-coach',
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestError(null);
    const result = await probeOpenJarvis(baseUrl);
    setProbe(result);
    if (result.ok) {
      const nextModel =
        selectedModel && result.models.includes(selectedModel)
          ? selectedModel
          : result.models[0] || selectedModel;
      setSelectedModel(nextModel);
      persistConfig(baseUrl, nextModel, isDefaultProvider);
      showToast(`Connected to ${result.service}.`, 'success');
    } else {
      showToast('Server not found yet. Open Setup & Developer Options below for help.', 'warning');
    }
    setTesting(false);
  };

  const handleToggleDefault = (checked: boolean) => {
    setIsDefaultProvider(checked);
    persistConfig(baseUrl, selectedModel, checked);
    showToast(
      checked
        ? 'Local Server is now active across Assistant, Overview, and Ask AI.'
        : 'Switched back to Local Coach (instant & offline).',
      'info'
    );
  };

  const unifiedMarkdown = useMemo(
    () =>
      buildUnifiedContextMarkdown({
        appName: ws.appName,
        profileTag: ws.profileTag,
        selectedDate,
        scopeLabel: 'Combined Notes & Progress',
        chapters: state.chapters,
        errorLog: state.errorLog,
        errorLogTitle: ws.errorLogTitle,
        statusLabels: ws.statusLabels,
        youtubeSources,
        sessions: activeLog.pwLectures,
        sessionPlural: ws.sessionPlural,
        pairCheck1Label: ws.pairCheck1Label,
        pairCheck2Label: ws.pairCheck2Label,
        localNotes,
        includeSyllabus: incRoadmap,
        includeErrors: incErrors,
        includeYouTube: incYouTube,
        includeSessions: incSessions,
        includeLocalNotes: incNotes,
        heading: 'Combined Study Pack',
      }),
    [
      activeLog.pwLectures,
      incErrors,
      incNotes,
      incRoadmap,
      incSessions,
      incYouTube,
      localNotes,
      selectedDate,
      state.chapters,
      state.errorLog,
      ws,
      youtubeSources,
    ]
  );

  const wordCount = useMemo(
    () => unifiedMarkdown.split(/\s+/).filter(Boolean).length,
    [unifiedMarkdown]
  );
  const cliAskCommand = useMemo(
    () => buildShellSafeJarvisAskCommand(testPrompt),
    [testPrompt]
  );

  const handleLiveRun = async () => {
    setTestBusy(true);
    setTestError(null);
    setTestReply(null);
    try {
      const res = await sendOpenJarvisChat({
        baseUrl,
        model: selectedModel,
        systemPrompt: `You are a concise, private local assistant helping inside Productive Registry.\n\n${unifiedMarkdown.slice(0, 9000)}`,
        messages: [{ role: 'user', content: testPrompt }],
      });
      setTestReply(res.reply);
      showToast(`Answered by ${res.modelUsed}.`, 'success');
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Could not reach your local server.');
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* Option 1: On-Device AI (inside this browser, no separate app needed) */}
      <WebEdgePanel onOpenAssistant={onOpenAssistant} />

      {/* Option 2: Connect a Computer (Optional) */}
      <div className="pr-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="pr-heading text-base font-bold text-ink sm:text-lg">
              Connect a Computer (Optional)
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary leading-relaxed">
              Running OpenJarvis, Ollama, or LiteRT-LM on a laptop or desktop? Connect it here for faster private answers.
            </p>
          </div>
          {probe && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                probe.ok ? 'text-recovery' : 'text-alert'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              {probe.ok ? `Connected · ${probe.latencyMs}ms` : 'Not running yet'}
            </span>
          )}
        </div>

        {/* Preset segmented switcher */}
        <div className="pr-scroll-x inline-flex max-w-full items-center gap-0.5 rounded-full bg-surface-muted/80 p-1">
          {SERVER_PRESETS.map((preset) => {
            const active = baseUrl === preset.url;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setBaseUrl(preset.url);
                  persistConfig(preset.url, selectedModel, isDefaultProvider);
                }}
                className={`pr-pill shrink-0 min-h-[32px] px-3.5 py-1.5 text-xs transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-surface text-ink font-semibold shadow-sm'
                    : 'text-ink-secondary font-medium hover:text-ink'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* URL + Test button */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            onBlur={() => persistConfig(baseUrl, selectedModel, isDefaultProvider)}
            placeholder="http://127.0.0.1:8000"
            aria-label="Local AI server address"
            className="pr-control min-h-[40px] flex-1 px-3 py-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => void handleTestConnection()}
            disabled={testing}
            className="pr-btn-radius inline-flex min-h-[40px] items-center justify-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{testing ? 'Checking…' : 'Test Connection'}</span>
          </button>
        </div>

        <p className="text-[11px] text-ink-muted">
          {addressSpace === 'loopback'
            ? 'Checking this device directly — nothing leaves your computer.'
            : addressSpace === 'local'
              ? 'Checking a device on your local Wi-Fi network.'
              : 'Using a custom server address.'}
        </p>

        {/* Model + Default switch */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Model</span>
            {probe?.ok && probe.models.length > 0 ? (
              <select
                value={selectedModel}
                onChange={(e) => {
                  setSelectedModel(e.target.value);
                  persistConfig(baseUrl, e.target.value, isDefaultProvider);
                }}
                className="pr-control min-h-[40px] w-full px-3 py-2 font-mono text-xs"
              >
                {probe.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={selectedModel}
                onChange={(e) => {
                  setSelectedModel(e.target.value);
                  persistConfig(baseUrl, e.target.value, isDefaultProvider);
                }}
                placeholder="Auto-picked once connected"
                className="pr-control min-h-[40px] w-full px-3 py-2 text-xs"
              />
            )}
          </label>

          <div className="flex flex-col justify-end">
            <label className="pr-card flex min-h-[40px] items-center gap-2.5 bg-canvas px-3 py-2 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={isDefaultProvider}
                onChange={(e) => handleToggleDefault(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              <span className="font-medium text-ink">Use everywhere (Assistant, Overview &amp; Ask AI)</span>
            </label>
          </div>
        </div>

        {probe && !probe.ok && probe.error && (
          <div className="pr-card border-alert/35 bg-alert-soft/60 p-3 text-xs text-alert space-y-1">
            <p className="font-semibold">Couldn&apos;t find a running server at that address.</p>
            <p className="leading-relaxed">{probe.error}</p>
            <p className="text-[11px] opacity-90">
              You can keep using <strong className="underline">Local Coach</strong> and <strong className="underline">Notes Studio</strong> right now with zero setup.
            </p>
          </div>
        )}

        {probe?.ok && (
          <div className="pr-card border-recovery/40 bg-recovery/5 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-recovery">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Connected to {probe.service} · {probe.models.length} model{probe.models.length === 1 ? '' : 's'} ready.
            </span>
            {onOpenAssistant && (
              <button
                type="button"
                onClick={onOpenAssistant}
                className="text-primary font-semibold hover:underline cursor-pointer"
              >
                Open Assistant →
              </button>
            )}
          </div>
        )}

        {/* Quick test only when connected or toggled */}
        <details className="border-t border-line pt-3 group" open={Boolean(probe?.ok || testReply || testError)}>
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-ink">
            <span>Try a test question</span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-2.5 space-y-2">
            <textarea
              rows={2}
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              className="pr-control w-full px-3 py-2 text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleLiveRun()}
                disabled={testBusy || !testPrompt.trim()}
                className="pr-btn-radius inline-flex min-h-[36px] items-center gap-1.5 border border-primary bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                {testBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Send test</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyText('oj-ask-cmd', cliAskCommand, 'Copied terminal command.')
                }
                className="pr-btn-radius inline-flex min-h-[36px] items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink cursor-pointer"
              >
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copiedKey === 'oj-ask-cmd' ? 'Copied' : 'Copy command'}</span>
              </button>
            </div>
            {testError && (
              <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
                {testError}
              </p>
            )}
            {testReply && (
              <div className="pr-card bg-canvas p-3">
                <SimpleMarkdown content={testReply} className="text-xs" />
              </div>
            )}
          </div>
        </details>

        <p className="flex items-start gap-2 border-t border-line pt-3 text-xs text-ink-secondary">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-recovery" aria-hidden="true" />
          <span>
            Everything here is free. Built-in <strong className="text-ink">Local Coach</strong>,{' '}
            <strong className="text-ink">Notes Studio</strong>, and on-device models work with no account and no API fees.
          </span>
        </p>
      </div>

      {/* Single quiet collapsible section for installs, exports & developer tools */}
      <details className="pr-panel p-4 sm:p-5 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-ink">
          <span>Advanced &amp; Setup Guides</span>
          <ChevronDown className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>

        <div className="mt-4 space-y-5 border-t border-line pt-4 text-xs">
          {/* Install commands */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-ink">Install a local server on your computer</h3>
              <a
                href="https://github.com/open-jarvis/OpenJarvis"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                OpenJarvis guide <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {[
                { key: 'oj-mac', label: 'Mac / Linux / WSL', cmd: OJ_INSTALL_MAC_LINUX },
                { key: 'oj-win', label: 'Windows (PowerShell)', cmd: OJ_INSTALL_WIN },
                { key: 'litert-cmd', label: 'LiteRT-LM Server', cmd: LITERT_SERVE_CMD },
              ].map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(item.key, item.cmd, 'Command copied.')}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      {copiedKey === item.key ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre className="pr-control overflow-x-auto px-3 py-2 font-mono text-[11px] text-ink">
                    {item.cmd}
                  </pre>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {OJ_COMMANDS.map((item, i) => (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => void copyText(`cli-${i}`, item.cmd, 'Command copied.')}
                  className="pr-card bg-canvas px-3 py-2 text-left hover:border-line-strong cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-[11px] font-semibold text-ink">
                      {item.cmd}
                    </code>
                    {copiedKey === `cli-${i}` ? (
                      <Check className="h-3 w-3 shrink-0 text-recovery" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0 text-ink-muted" aria-hidden="true" />
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-ink-muted">{item.label}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Combined Study Pack export */}
          <div className="space-y-2.5 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-ink">Export combined study pack (.md)</h3>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {wordCount} words · ~{Math.max(1, Math.round(wordCount / 220))} min read
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Roadmap', val: incRoadmap, set: setIncRoadmap },
                { label: ws.errorLogTitle, val: incErrors, set: setIncErrors },
                { label: `YouTube (${youtubeSources.length})`, val: incYouTube, set: setIncYouTube },
                { label: `Notes (${localNotes.length})`, val: incNotes, set: setIncNotes },
                { label: 'Today', val: incSessions, set: setIncSessions },
              ].map((opt) => (
                <label
                  key={opt.label}
                  className="inline-flex min-h-[34px] items-center gap-1.5 text-ink-secondary cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={opt.val}
                    onChange={(e) => opt.set(e.target.checked)}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyText('oj-pack', unifiedMarkdown, 'Study pack copied.')
                }
                className="pr-btn-radius inline-flex min-h-[36px] items-center gap-1.5 border border-primary bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copiedKey === 'oj-pack' ? 'Copied' : 'Copy text'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(
                    `study-pack-${selectedDate}.md`,
                    unifiedMarkdown,
                    'text/markdown'
                  );
                  showToast('Downloaded study pack.', 'success');
                }}
                className="pr-btn-radius inline-flex min-h-[36px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .md</span>
              </button>
            </div>
          </div>

          {/* Optional MCP & desktop tools */}
          <div className="space-y-2.5 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-ink">External AI apps (MCP link)</h3>
                <p className="text-[11px] text-ink-muted">
                  Connect tools like Claude, Cursor, or Google AI Edge Gallery to this workspace&apos;s planning helpers.
                </p>
              </div>
              <a
                href="/.well-known/mcp.json"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
              >
                mcp.json <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                readOnly
                aria-label="MCP Server URL"
                value="http://127.0.0.1:3000/mcp"
                className="pr-control min-h-[38px] flex-1 px-3 py-2 font-mono text-xs text-ink"
              />
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'mcp-url',
                    'http://127.0.0.1:3000/mcp',
                    'Local link copied.'
                  )
                }
                className="pr-btn-radius inline-flex min-h-[38px] items-center justify-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'mcp-url' ? (
                  <Check className="h-3.5 w-3.5 text-recovery" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>
            <p className="text-[11px] text-ink-muted">
              Optional voice companion install:{' '}
              <button
                type="button"
                onClick={() =>
                  void copyText('freefall-cmd', FREEFALL_INSTALL_CMD, 'Install command copied.')
                }
                className="font-mono text-primary hover:underline cursor-pointer"
              >
                {copiedKey === 'freefall-cmd' ? 'Copied!' : 'Copy Freefall command'}
              </button>
            </p>
          </div>
        </div>
      </details>
    </section>
  );
}
