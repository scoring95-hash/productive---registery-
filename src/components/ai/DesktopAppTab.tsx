import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  Loader2,
  PlugZap,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadLocalCustomNotes } from '../../utils/notebookEngine';
import {
  DEFAULT_LITERT_LM_URL,
  DEFAULT_OLLAMA_URL,
  DEFAULT_OPENJARVIS_URL,
  detectAddressSpace,
  loadOpenJarvisConfig,
  OpenJarvisProbeResult,
  probeOpenJarvis,
  saveOpenJarvisConfig,
} from '../../utils/openJarvis';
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

  React.useEffect(() => {
    const sync = () => {
      const cfg = loadOpenJarvisConfig();
      setIsDefaultProvider(cfg.provider === 'openjarvis');
    };
    window.addEventListener('pr-openjarvis-config-updated', sync);
    return () => window.removeEventListener('pr-openjarvis-config-updated', sync);
  }, []);

  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<OpenJarvisProbeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Unified 3-Way Context Fusion controls
  const [incRoadmap, setIncRoadmap] = useState(true);
  const [incErrors, setIncErrors] = useState(true);
  const [incYouTube, setIncYouTube] = useState(true);
  const [incNotes, setIncNotes] = useState(true);
  const [incSessions, setIncSessions] = useState(true);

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

  const persistConfig = (nextUrl: string, nextModel: string, explicitUsePc?: boolean) => {
    const current = loadOpenJarvisConfig();
    const nextProvider =
      typeof explicitUsePc === 'boolean'
        ? explicitUsePc
          ? 'openjarvis'
          : current.provider === 'openjarvis'
            ? 'local-coach'
            : current.provider
        : current.provider;
    saveOpenJarvisConfig({
      baseUrl: nextUrl,
      model: nextModel,
      provider: nextProvider,
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    const result = await probeOpenJarvis(baseUrl);
    setProbe(result);
    if (result.ok) {
      const nextModel =
        selectedModel && result.models.includes(selectedModel)
          ? selectedModel
          : result.models[0] || selectedModel;
      setSelectedModel(nextModel);
      persistConfig(baseUrl, nextModel);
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
        ? 'Assistant & Ctrl/Cmd+J now route to your PC Server.'
        : 'Switched default back to Local Coach.',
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

  return (
    <section className="space-y-4">
      {/* On-Device Tablet Browser AI (Zero PC / Zero Python / Free) */}
      <WebEdgePanel onOpenAssistant={onOpenAssistant} />

      {/* Optional PC / Laptop Server: Compact Calm Workspace */}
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
    </section>
  );
}
