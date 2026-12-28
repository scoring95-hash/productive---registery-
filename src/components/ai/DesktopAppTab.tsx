import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  KeyRound,
  Laptop,
  Loader2,
  PlugZap,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import {
  ByokGeminiModel,
  loadByokGeminiConfig,
  saveByokGeminiConfig,
  testByokGeminiKey,
} from '../../utils/byokGemini';
import {
  connectMcpServer,
  loadMcpServers,
  McpServerEntry,
  saveMcpServers,
} from '../../utils/mcpClient';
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
  { label: 'Verify setup & local models', cmd: 'jarvis doctor' },
  { label: 'Launch OpenJarvis Desktop GUI', cmd: 'jarvis gui' },
  { label: 'Start local OpenAI-compatible server', cmd: 'jarvis serve' },
  { label: 'Generate fresh morning digest', cmd: 'jarvis digest --fresh' },
  { label: 'Connect Google Drive context', cmd: 'jarvis connect gdrive' },
  { label: 'Install arXiv research skill', cmd: 'jarvis skill install hermes:arxiv' },
];
const OJ_PRESETS = [
  {
    name: 'morning-digest-minimal',
    role: 'Daily study & tasks briefing on low RAM laptops',
  },
  {
    name: 'deep-research',
    role: 'Multi-step reading synthesis across notes & papers',
  },
  {
    name: 'code-assistant',
    role: 'Local coding & debugging partner with zero API bill',
  },
  {
    name: 'chat-simple',
    role: 'Fast everyday Q&A using a lightweight Ollama model',
  },
];

const FREEFALL_INSTALL_CMD =
  'curl -fsSL https://walidboulanouar.github.io/freefall/install.sh | sh';
const FREEFALL_SOURCE_CMD =
  'git clone https://github.com/walidboulanouar/freefall && cd freefall && make app';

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

  // Browser BYOK Gemini API Key
  const initialByok = useMemo(() => loadByokGeminiConfig(), []);
  const [byokKey, setByokKey] = useState(initialByok.apiKey);
  const [byokModel, setByokModel] = useState<ByokGeminiModel>(initialByok.model);
  const [byokTesting, setByokTesting] = useState(false);
  const [byokStatus, setByokStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // Browser MCP Client Servers
  const [mcpServers, setMcpServers] = useState<McpServerEntry[]>(() => loadMcpServers());
  const [newMcpUrl, setNewMcpUrl] = useState('');
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);

  const handleSaveAndTestByok = async () => {
    const trimmed = byokKey.trim();
    saveByokGeminiConfig({ apiKey: trimmed, model: byokModel });
    if (!trimmed) {
      setByokStatus(null);
      showToast('Gemini API key cleared from browser.', 'info');
      return;
    }
    setByokTesting(true);
    setByokStatus(null);
    const res = await testByokGeminiKey(trimmed, byokModel);
    if (res.ok) {
      setByokStatus({ ok: true, msg: `Verified! ${byokModel} is ready in AI → Assistant.` });
      showToast('Gemini API key verified and saved locally!', 'success');
    } else {
      setByokStatus({ ok: false, msg: res.error || 'Key verification failed.' });
      showToast('Could not verify Gemini key.', 'warning');
    }
    setByokTesting(false);
  };

  const handleConnectMcp = async (serverId: string, url: string) => {
    setMcpBusyId(serverId);
    const res = await connectMcpServer(url);
    setMcpServers((prev) => {
      const next = prev.map((s) =>
        s.id === serverId
          ? {
              ...s,
              name: res.serverName || s.name,
              tools: res.ok ? res.tools : s.tools,
              lastConnectedAt: res.ok ? new Date().toISOString() : s.lastConnectedAt,
              lastError: res.ok ? undefined : res.error,
            }
          : s
      );
      saveMcpServers(next);
      return next;
    });
    if (res.ok) {
      showToast(`Connected ${res.serverName || 'MCP'} (${res.tools.length} tools)!`, 'success');
    } else {
      showToast(res.error || 'MCP connection failed.', 'warning');
    }
    setMcpBusyId(null);
  };

  const handleAddMcpServer = async () => {
    const clean = newMcpUrl.trim();
    if (!clean) return;
    const id = `mcp-${Date.now()}`;
    let fallbackName = 'Custom MCP';
    try {
      fallbackName = new URL(clean).hostname;
    } catch {
      // Keep fallback
    }
    const entry: McpServerEntry = {
      id,
      name: fallbackName,
      url: clean,
      enabled: true,
      tools: [],
    };
    const next = [...mcpServers, entry];
    setMcpServers(next);
    saveMcpServers(next);
    setNewMcpUrl('');
    await handleConnectMcp(id, clean);
  };

  // Unified 3-Way Context Fusion controls
  const [incRoadmap, setIncRoadmap] = useState(true);
  const [incErrors, setIncErrors] = useState(true);
  const [incYouTube, setIncYouTube] = useState(true);
  const [incNotes, setIncNotes] = useState(true);
  const [incSessions, setIncSessions] = useState(true);

  // Inline Live Tester
  const [testPrompt, setTestPrompt] = useState(
    'Create a calm 3-step plan from my attached YouTube notes, pending roadmap, and errors.'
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
      showToast(`Connected to ${result.service} in ${result.latencyMs} ms!`, 'success');
    } else {
      showToast('Could not connect yet — check setup tips below.', 'warning');
    }
    setTesting(false);
  };

  const handleToggleDefault = (checked: boolean) => {
    setIsDefaultProvider(checked);
    persistConfig(baseUrl, selectedModel, checked);
    showToast(
      checked
        ? 'Assistant & Ctrl/Cmd+J now route to local OpenJarvis.'
        : 'Switched default back to Local Coach (Zero API Key).',
      'info'
    );
  };

  const unifiedMarkdown = useMemo(
    () =>
      buildUnifiedContextMarkdown({
        appName: ws.appName,
        profileTag: ws.profileTag,
        selectedDate,
        scopeLabel: 'Unified YouTube + NotebookLM + OpenJarvis',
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
        heading: 'Unified Knowledge Pack (YouTube + NotebookLM + OpenJarvis)',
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
  const estTokens = Math.round(wordCount * 1.33);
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
        systemPrompt: `You are OpenJarvis, a local-first personal AI merged with Productive Registry (YouTube + NotebookLM). Be concise, structured, and actionable.\n\n${unifiedMarkdown.slice(0, 9000)}`,
        messages: [{ role: 'user', content: testPrompt }],
      });
      setTestReply(res.reply);
      showToast(`Answered locally by ${res.modelUsed}.`, 'success');
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Local run failed.');
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* On-Device Tablet Browser AI (Zero PC / Zero Python / Free) */}
      <WebEdgePanel onOpenAssistant={onOpenAssistant} />

      {/* Friendly 3-Step Quick Start Banner for PC/Laptop */}
      <div className="pr-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-recovery">
              Optional PC / Laptop Server · 100% Free
            </p>
            <h2 className="pr-heading text-base font-bold text-ink sm:text-lg">
              OpenJarvis / Ollama / LiteRT-LM Server
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Have a laptop or PC? Run OpenJarvis, Ollama, or Google AI Edge LiteRT-LM there and connect from any browser.
            </p>
          </div>
          <a
            href="https://github.com/open-jarvis/OpenJarvis"
            target="_blank"
            rel="noreferrer"
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-primary"
          >
            <span>OpenJarvis GitHub</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          {[
            {
              step: '1',
              title: 'Install once on your PC',
              body: 'Copy the single command for Mac, Linux, or Windows below.',
            },
            {
              step: '2',
              title: 'Start the free local server',
              body: 'Run jarvis serve — everything stays private on your own computer.',
            },
            {
              step: '3',
              title: 'Click Test Connection',
              body: 'Then switch on "Use in Assistant & Ctrl+J" to chat right here.',
            },
          ].map((s) => (
            <div key={s.step} className="pr-card bg-canvas p-3 flex items-start gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-bold text-primary">
                {s.step}
              </span>
              <div>
                <p className="font-semibold text-ink">{s.title}</p>
                <p className="mt-0.5 text-ink-secondary leading-relaxed">{s.body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Primary Two-Card Calm Workspace: Connect + Install */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="pr-panel p-4 sm:p-5 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="pr-heading-sm text-sm font-bold text-ink flex items-center gap-1.5">
                <PlugZap className="h-4 w-4 text-primary" />
                Connect to Your Computer
              </h3>
              <p className="text-[11px] text-ink-secondary">
                {addressSpace === 'loopback'
                  ? 'Looking on this computer (private & fast).'
                  : addressSpace === 'local'
                    ? 'Looking on your local Wi-Fi network.'
                    : 'Using a custom server address.'}
              </p>
            </div>
            {probe && (
              <span
                className={`pr-pill inline-flex items-center gap-1 border px-2.5 py-0.5 text-[11px] font-semibold ${
                  probe.ok
                    ? 'border-recovery/40 bg-recovery/10 text-recovery'
                    : 'border-alert/40 bg-alert-soft text-alert'
                }`}
              >
                <Activity className="h-3 w-3" />
                {probe.ok ? `Connected · ${probe.latencyMs}ms` : 'Not running yet'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setBaseUrl(DEFAULT_OPENJARVIS_URL);
                persistConfig(DEFAULT_OPENJARVIS_URL, selectedModel, isDefaultProvider);
              }}
              className={`pr-pill border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                baseUrl === DEFAULT_OPENJARVIS_URL
                  ? 'border-primary bg-primary text-primary-ink'
                  : 'border-line bg-canvas text-ink-secondary'
              }`}
            >
              OpenJarvis (Recommended)
            </button>
            <button
              type="button"
              onClick={() => {
                setBaseUrl(DEFAULT_OLLAMA_URL);
                persistConfig(DEFAULT_OLLAMA_URL, selectedModel, isDefaultProvider);
              }}
              className={`pr-pill border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                baseUrl === DEFAULT_OLLAMA_URL
                  ? 'border-primary bg-primary text-primary-ink'
                  : 'border-line bg-canvas text-ink-secondary'
              }`}
            >
              Ollama App
            </button>
            <button
              type="button"
              onClick={() => {
                setBaseUrl(DEFAULT_LITERT_LM_URL);
                persistConfig(DEFAULT_LITERT_LM_URL, selectedModel, isDefaultProvider);
              }}
              className={`pr-pill border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                baseUrl === DEFAULT_LITERT_LM_URL
                  ? 'border-primary bg-primary text-primary-ink'
                  : 'border-line bg-canvas text-ink-secondary'
              }`}
            >
              Google AI Edge (LiteRT-LM)
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              onBlur={() => persistConfig(baseUrl, selectedModel, isDefaultProvider)}
              placeholder="http://127.0.0.1:8000"
              aria-label="OpenJarvis or Ollama URL"
              className="pr-control flex-1 px-3 py-2 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => void handleTestConnection()}
              disabled={testing}
              className="pr-btn-radius inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlugZap className="h-3.5 w-3.5" />
              )}
              <span>{testing ? 'Checking…' : 'Test Connection'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-ink-secondary">
              <span>AI Model</span>
              {probe?.ok && probe.models.length > 0 ? (
                <select
                  value={selectedModel}
                  onChange={(e) => {
                    setSelectedModel(e.target.value);
                    persistConfig(baseUrl, e.target.value, isDefaultProvider);
                  }}
                  className="pr-control w-full px-3 py-2 font-mono text-xs"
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
                  placeholder="Auto-pick when connected"
                  className="pr-control w-full px-3 py-2 text-xs"
                />
              )}
            </label>

            <div className="flex flex-col justify-end">
              <label className="pr-card flex items-center gap-2.5 bg-canvas px-3 py-2 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={isDefaultProvider}
                  onChange={(e) => handleToggleDefault(e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                <span className="font-medium text-ink">Use in Assistant &amp; Ctrl+J</span>
              </label>
            </div>
          </div>

          {probe && !probe.ok && probe.error && (
            <div className="pr-card border-alert/35 bg-alert-soft/60 p-3 text-xs text-alert space-y-1.5">
              <p className="font-semibold">OpenJarvis isn&apos;t running yet — no problem!</p>
              <p className="leading-relaxed">{probe.error}</p>
              <p className="text-[11px] opacity-90">
                Meanwhile, <strong className="underline">Local Coach</strong> and <strong className="underline">NotebookLM Studio</strong> already work right now for free without installing anything.
              </p>
            </div>
          )}

          {probe?.ok && (
            <div className="pr-card border-recovery/40 bg-recovery/5 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-recovery">
                <CheckCircle2 className="h-4 w-4" />
                Ready! {probe.service} found {probe.models.length} local model{probe.models.length === 1 ? '' : 's'}.
              </span>
              {onOpenAssistant && (
                <button
                  type="button"
                  onClick={onOpenAssistant}
                  className="text-primary font-semibold hover:underline cursor-pointer"
                >
                  Start Chatting →
                </button>
              )}
            </div>
          )}

          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-xs font-semibold text-ink">Try a Quick Question</p>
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
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-50 cursor-pointer"
              >
                {testBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>Ask OpenJarvis</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyText('oj-ask-cmd', cliAskCommand, 'Copied terminal command.')
                }
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink cursor-pointer"
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>{copiedKey === 'oj-ask-cmd' ? 'Copied!' : 'Copy Command'}</span>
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
        </div>

        {/* Simple One-Command Installer Card */}
        <div className="pr-panel p-4 sm:p-5 space-y-3.5 lg:col-span-5">
          <h3 className="pr-heading-sm text-sm font-bold text-ink">
            One-Command Setup
          </h3>
          <p className="text-xs text-ink-secondary">
            Pick your computer below, paste into Terminal (or PowerShell), and you&apos;re set up for free.
          </p>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-ink">Mac / Linux / WSL</p>
              <button
                type="button"
                onClick={() =>
                  void copyText('oj-mac', OJ_INSTALL_MAC_LINUX, 'Mac/Linux command copied.')
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
              >
                <Copy className="h-3 w-3" /> {copiedKey === 'oj-mac' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="pr-control overflow-x-auto px-3 py-2 font-mono text-[11px] text-ink">
              {OJ_INSTALL_MAC_LINUX}
            </pre>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-ink">Windows (PowerShell)</p>
              <button
                type="button"
                onClick={() =>
                  void copyText('oj-win', OJ_INSTALL_WIN, 'Windows command copied.')
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
              >
                <Copy className="h-3 w-3" /> {copiedKey === 'oj-win' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="pr-control overflow-x-auto px-3 py-2 font-mono text-[11px] text-ink">
              {OJ_INSTALL_WIN}
            </pre>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-ink">Google AI Edge Gallery Models (LiteRT-LM)</p>
              <button
                type="button"
                onClick={() =>
                  void copyText('litert-cmd', LITERT_SERVE_CMD, 'LiteRT-LM command copied.')
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
              >
                <Copy className="h-3 w-3" /> {copiedKey === 'litert-cmd' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="pr-control overflow-x-auto px-3 py-2 font-mono text-[11px] text-ink">
              {LITERT_SERVE_CMD}
            </pre>
            <p className="text-[10px] leading-snug text-ink-muted">
              Runs the same <code className="font-mono">.litertlm</code> / Gemma models used by AI Edge Gallery locally on port <code className="font-mono">9379</code>.
            </p>
          </div>

          <div className="pr-card bg-canvas p-3 space-y-1 text-xs">
            <p className="font-semibold text-ink flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-recovery" />
              What costs money?
            </p>
            <p className="text-ink-secondary leading-relaxed">
              <strong className="text-ink">Nothing.</strong> YouTube Focus, Local NotebookLM, Local Coach, and OpenJarvis with Ollama are all 100% free &amp; open-source.
            </p>
          </div>
        </div>
      </div>

      {/* Collapsible Power-User Tools: 3-Way Context Pack */}
      <details className="pr-panel p-4 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <Cpu className="h-4 w-4 text-primary" />
            Export Combined Study Pack (YouTube + NotebookLM + Roadmap · ~{Math.max(1, Math.round(wordCount / 220))} min read)
          </span>
          <ChevronDown className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3.5 space-y-3 border-t border-line pt-3.5">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              { label: 'Roadmap', val: incRoadmap, set: setIncRoadmap },
              { label: ws.errorLogTitle, val: incErrors, set: setIncErrors },
              { label: `YouTube (${youtubeSources.length})`, val: incYouTube, set: setIncYouTube },
              { label: `Notes (${localNotes.length})`, val: incNotes, set: setIncNotes },
              { label: 'Today', val: incSessions, set: setIncSessions },
            ].map((opt) => (
              <label
                key={opt.label}
                className={`pr-pill inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] cursor-pointer ${
                  opt.val
                    ? 'border-primary bg-primary-soft/45 text-ink font-medium'
                    : 'border-line bg-canvas text-ink-muted'
                }`}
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
          <pre className="pr-control max-h-56 overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs leading-relaxed text-ink-secondary pr-scroll-subtle">
            {unifiedMarkdown}
          </pre>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void copyText('oj-pack', unifiedMarkdown, 'Unified study pack copied.')
              }
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copiedKey === 'oj-pack' ? 'Copied' : 'Copy Bundle'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                downloadTextFile(
                  `openjarvis-context-${selectedDate}.md`,
                  unifiedMarkdown,
                  'text/markdown'
                );
                showToast('Downloaded .md study pack.', 'success');
              }}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Download .md
            </button>
            <span className="ml-auto font-mono text-[10px] text-ink-muted tabular-nums">
              {wordCount} words · ~{estTokens} tokens
            </span>
          </div>
        </div>
      </details>

      {/* Collapsible Power-User Tools: CLI Commands & Presets */}
      <details className="pr-panel p-4 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <Terminal className="h-4 w-4 text-ink-secondary" />
            Advanced: OpenJarvis CLI Commands &amp; Presets
          </span>
          <ChevronDown className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3.5 grid grid-cols-1 gap-4 border-t border-line pt-3.5 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-7">
            {OJ_COMMANDS.map((item, i) => (
              <div
                key={item.cmd}
                className="pr-card bg-canvas px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-semibold text-ink truncate">
                    {item.cmd}
                  </p>
                  <p className="text-[10px] text-ink-muted">{item.label}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(`cli-${i}`, item.cmd, 'Command copied.')}
                  aria-label={`Copy ${item.cmd}`}
                  className="shrink-0 text-primary cursor-pointer"
                >
                  {copiedKey === `cli-${i}` ? (
                    <Check className="h-3.5 w-3.5 text-recovery" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 lg:col-span-5 content-start">
            {OJ_PRESETS.map((p) => (
              <div key={p.name} className="pr-card bg-canvas p-2.5 text-xs">
                <p className="font-mono font-semibold text-primary text-[11px]">{p.name}</p>
                <p className="mt-0.5 text-ink-secondary">{p.role}</p>
              </div>
            ))}
          </div>
        </div>
      </details>

      {/* Collapsible Optional Companion: Freefall Desktop Voice Agent */}
      <details className="pr-panel p-4 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <Laptop className="h-4 w-4 text-ink-secondary" />
            Optional: Freefall Desktop Voice Agent (walidboulanouar/freefall)
          </span>
          <ChevronDown className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-3 border-t border-line pt-3 text-xs text-ink-secondary">
          <p>
            Optional open-source voice agent (Mac Apple Silicon, early Windows/Linux previews) that can control browser apps like YouTube and Google NotebookLM by voice.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <pre className="pr-control overflow-x-auto px-3 py-2 font-mono text-[11px] text-ink">
              {FREEFALL_INSTALL_CMD}
            </pre>
            <pre className="pr-control overflow-x-auto px-3 py-2 font-mono text-[11px] text-ink">
              {FREEFALL_SOURCE_CMD}
            </pre>
          </div>
        </div>
      </details>

      {/* Curated Free Open-Source Repos Found via GitHub */}
      <details className="pr-panel p-4 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <ExternalLink className="h-4 w-4 text-primary" />
            Free Open-Source Ecosystem Repos (Upgrade Anytime at $0)
          </span>
          <ChevronDown className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {[
            { name: 'lfnovo/open-notebook', stars: '43.3k', license: 'MIT', role: 'Full self-hosted NotebookLM alternative with podcasts & PDFs.', url: 'https://github.com/lfnovo/open-notebook' },
            { name: 'khoj-ai/khoj', stars: '38.5k', license: 'AGPL-3.0', role: 'Private AI second brain, agents & scheduled deep research.', url: 'https://github.com/khoj-ai/khoj' },
            { name: 'open-jarvis/OpenJarvis', stars: '24.3k', license: 'Apache 2.0', role: 'Local-first personal AI assistant with Ollama & Desktop GUI.', url: 'https://github.com/open-jarvis/OpenJarvis' },
            { name: 'mlc-ai/web-llm', stars: '19.5k', license: 'Apache 2.0', role: 'Run open LLMs directly inside your browser via WebGPU.', url: 'https://github.com/mlc-ai/web-llm' },
            { name: 'MODSetter/SurfSense', stars: '17.6k', license: 'Apache 2.0', role: 'Air-gapped private NotebookLM alternative for local documents.', url: 'https://github.com/MODSetter/SurfSense' },
            { name: 'jdepoix/youtube-transcript-api', stars: '8.8k', license: 'MIT', role: 'Fetch YouTube captions/transcripts free with zero API key.', url: 'https://github.com/jdepoix/youtube-transcript-api' },
          ].map((repo) => (
            <a
              key={repo.name}
              href={repo.url}
              target="_blank"
              rel="noreferrer"
              className="pr-card bg-canvas p-3 space-y-1 hover:border-primary transition-colors block"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[11px] font-semibold text-primary truncate">{repo.name}</p>
                <span className="shrink-0 text-[10px] font-mono text-ink-muted">★ {repo.stars}</span>
              </div>
              <p className="text-ink-secondary leading-relaxed">{repo.role}</p>
              <p className="text-[10px] text-ink-muted">{repo.license}</p>
            </a>
          ))}
        </div>
      </details>

      {/* Remote MCP Server URL Card (Google AI Edge Gallery, Claude, Cursor, Antigravity) */}
      <div className="pr-panel p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">
              Remote MCP Server · Streamable HTTP · Free
            </p>
            <h3 className="pr-heading-sm text-sm font-bold text-ink">
              Connect Productive Registry to External AI Apps
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Paste this URL into Google AI Edge Gallery (Android MCP), Claude, Cursor, or Antigravity to use planning, 24-hour budget, Grill Me quiz, flashcard, and YouTube tools.
            </p>
          </div>
          <a
            href="/.well-known/mcp.json"
            target="_blank"
            rel="noreferrer"
            className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink hover:border-primary"
          >
            <span>mcp.json</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            readOnly
            aria-label="MCP Server URL"
            value="https://productive-registry.cloud.run/mcp"
            className="pr-control flex-1 px-3 py-2 font-mono text-xs text-ink"
          />
          <button
            type="button"
            onClick={() =>
              void copyText(
                'mcp-url',
                'https://productive-registry.cloud.run/mcp',
                'MCP URL copied!'
              )
            }
            className="pr-btn-radius inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink cursor-pointer whitespace-nowrap"
          >
            {copiedKey === 'mcp-url' ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Copy MCP URL'}</span>
          </button>
        </div>

        <p className="text-[11px] text-ink-muted">
          Privacy note: personal logs stay in your browser <code className="font-mono">localStorage</code>. Export a backup JSON in Customize and pass it to <code className="font-mono">analyze_workspace_snapshot</code> if you want an external AI to review your own progress.
        </p>
      </div>

      {/* Browser Gemini API Key (BYOK · Free Tier from Google AI Studio) */}
      <div className="pr-panel p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">
              Bring Your Own Key · Saved Only in Your Browser
            </p>
            <h3 className="pr-heading-sm text-sm font-bold text-ink flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Gemini API Key (Google AI Studio Free Tier)</span>
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Paste a free Gemini API key to unlock Gemini + automatic MCP tool calling right inside this website.
            </p>
          </div>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-primary hover:border-primary"
          >
            <span>Get Free Key</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="password"
            value={byokKey}
            onChange={(e) => setByokKey(e.target.value)}
            placeholder="AIza..."
            aria-label="Gemini API Key"
            autoComplete="off"
            className="pr-control sm:col-span-6 px-3 py-2 font-mono text-xs"
          />
          <select
            value={byokModel}
            onChange={(e) => {
              const m = e.target.value as ByokGeminiModel;
              setByokModel(m);
              saveByokGeminiConfig({ apiKey: byokKey, model: m });
            }}
            aria-label="Gemini model"
            className="pr-control sm:col-span-3 px-3 py-2 font-mono text-xs"
          >
            <option value="gemini-2.5-flash">gemini-2.5-flash (Fast)</option>
            <option value="gemini-2.5-pro">gemini-2.5-pro (Reasoning)</option>
            <option value="gemini-2.0-flash">gemini-2.0-flash (Lite)</option>
          </select>
          <button
            type="button"
            onClick={() => void handleSaveAndTestByok()}
            disabled={byokTesting}
            className="pr-btn-radius sm:col-span-3 inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {byokTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{byokTesting ? 'Testing…' : byokKey.trim() ? 'Save & Test' : 'Clear Key'}</span>
          </button>
        </div>

        {byokStatus && (
          <p
            className={`pr-card px-3 py-2 text-xs ${
              byokStatus.ok
                ? 'border-recovery/40 bg-recovery/10 text-recovery'
                : 'border-alert/40 bg-alert-soft text-alert'
            }`}
          >
            {byokStatus.msg}
          </p>
        )}
      </div>

      {/* MCP Client (Connect & Call MCP Tools Inside Web Chat) */}
      <div className="pr-panel p-4 sm:p-5 space-y-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-recovery">
            MCP Client · Use Tools Inside Web Chat
          </p>
          <h3 className="pr-heading-sm text-sm font-bold text-ink">
            Connected MCP Servers
          </h3>
          <p className="mt-0.5 text-xs text-ink-secondary">
            Connect Streamable HTTP MCP URLs so Gemini (BYOK) can call them automatically — or run <code className="font-mono">/mcp tool_name</code> in any chat engine.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={newMcpUrl}
            onChange={(e) => setNewMcpUrl(e.target.value)}
            placeholder="https://example.com/mcp"
            aria-label="Add MCP server URL"
            className="pr-control flex-1 px-3 py-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => void handleAddMcpServer()}
            disabled={!newMcpUrl.trim() || mcpBusyId !== null}
            className="pr-btn-radius inline-flex items-center justify-center gap-1.5 border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <PlugZap className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Add &amp; Connect</span>
          </button>
        </div>

        <div className="space-y-2">
          {mcpServers.map((srv) => (
            <div key={srv.id} className="pr-card bg-canvas p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-semibold text-ink cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={srv.enabled}
                    onChange={(e) => {
                      const next = mcpServers.map((s) =>
                        s.id === srv.id ? { ...s, enabled: e.target.checked } : s
                      );
                      setMcpServers(next);
                      saveMcpServers(next);
                    }}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className="truncate">{srv.name}</span>
                  <span className="rounded-full bg-surface-muted px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                    {srv.tools.length} tools
                  </span>
                </label>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleConnectMcp(srv.id, srv.url)}
                    disabled={mcpBusyId === srv.id}
                    className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-primary cursor-pointer"
                  >
                    {mcpBusyId === srv.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <PlugZap className="h-3 w-3 text-primary" aria-hidden="true" />
                    )}
                    <span>{srv.tools.length > 0 ? 'Refresh' : 'Connect'}</span>
                  </button>
                  {srv.id !== 'productive-registry' && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = mcpServers.filter((s) => s.id !== srv.id);
                        setMcpServers(next);
                        saveMcpServers(next);
                      }}
                      aria-label={`Remove ${srv.name}`}
                      className="pr-btn-radius p-1 text-ink-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <p className="font-mono text-[10px] text-ink-muted truncate">{srv.url}</p>

              {srv.lastError && (
                <p className="text-[11px] text-alert">{srv.lastError}</p>
              )}

              {srv.tools.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {srv.tools.map((t) => (
                    <span
                      key={t.name}
                      title={t.description || t.name}
                      className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[10px] text-ink-secondary"
                    >
                      {t.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
