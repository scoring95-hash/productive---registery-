import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadLocalCustomNotes } from '../../utils/notebookEngine';
import {
  AiProviderId,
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
import {
  checkGeminiHeliumHealth,
  clearGeminiApiKey,
  GEMINI_HELIUM_LABEL,
  GEMINI_HELIUM_MODEL,
  getGeminiHeliumStatus,
  getGeminiStatusMeta,
  getGeminiKeyStorageMode,
  hasGeminiApiKey,
  isGeminiKeyStorageEncrypted,
  saveGeminiApiKey,
  GeminiKeyStorageMode,
  testGeminiApiKey,
} from '../../utils/geminiHelium';
import { subscribeWebEdge, getWebEdgeSnapshot } from '../../utils/webEdgeAI';
import { HeliumOrb3D } from '../HeliumOrb3D';
import { TiltCard3D } from '../TiltCard3D';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { buildUnifiedContextMarkdown, copyTextWithFallback, downloadTextFile } from './shared';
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
  const [activeProvider, setActiveProvider] = useState<AiProviderId>(initialCfg.provider);
  const [baseUrl, setBaseUrl] = useState(initialCfg.baseUrl);
  const [selectedModel, setSelectedModel] = useState(initialCfg.model);

  // Personal Assistant BYOK & Live Health State
  const [heliumStatus, setHeliumStatus] = useState(() => getGeminiHeliumStatus());
  const [savedKeyExists, setSavedKeyExists] = useState(() => hasGeminiApiKey());
  const keyStorageEncrypted = isGeminiKeyStorageEncrypted();
  const [keyStorageMode, setKeyStorageMode] = useState<GeminiKeyStorageMode>(
    () => getGeminiKeyStorageMode() ?? 'session'
  );
  // Never prefill a saved secret into the DOM. Paste a new key to replace it.
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [heliumTesting, setHeliumTesting] = useState(false);
  const [heliumTestResult, setHeliumTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    message: string;
  } | null>(null);

  const [edgeSnap, setEdgeSnap] = useState(() => getWebEdgeSnapshot());
  const edgeReady = edgeSnap.status === 'ready';
  const edgeUnsupported = edgeSnap.webGpuSupported === false;

  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<OpenJarvisProbeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Study pack export toggles (inside Advanced)
  const [incRoadmap, setIncRoadmap] = useState(true);
  const [incErrors, setIncErrors] = useState(false);
  const [incYouTube, setIncYouTube] = useState(false);
  const [incNotes, setIncNotes] = useState(false);
  const [incSessions, setIncSessions] = useState(true);

  // Quick test prompt
  const [testPrompt, setTestPrompt] = useState(
    'Give me a calm 3-step plan from my pending topics and recent notes.'
  );
  const [testBusy, setTestBusy] = useState(false);
  const [testReply, setTestReply] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const addressSpace = detectAddressSpace(baseUrl);

  useEffect(() => {
    void checkGeminiHeliumHealth();
    const syncOj = () => {
      const cfg = loadOpenJarvisConfig();
      setActiveProvider(cfg.provider);
      setBaseUrl(cfg.baseUrl);
      setSelectedModel(cfg.model);
    };
    const syncGemini = () => {
      setHeliumStatus(getGeminiHeliumStatus());
      setSavedKeyExists(hasGeminiApiKey());
    };
    const unsubEdge = subscribeWebEdge(() => {
      setEdgeSnap(getWebEdgeSnapshot());
    });
    window.addEventListener('pr-openjarvis-config-updated', syncOj);
    window.addEventListener('pr-gemini-status-updated', syncGemini);
    window.addEventListener('pr-gemini-config-updated', syncGemini);
    window.addEventListener('pr-privacy-prefs-updated', syncGemini);
    return () => {
      unsubEdge();
      window.removeEventListener('pr-openjarvis-config-updated', syncOj);
      window.removeEventListener('pr-gemini-status-updated', syncGemini);
      window.removeEventListener('pr-gemini-config-updated', syncGemini);
      window.removeEventListener('pr-privacy-prefs-updated', syncGemini);
    };
  }, []);

  const copyText = async (key: string, text: string, label: string) => {
    try {
      if (!(await copyTextWithFallback(text))) throw new Error("copy failed");
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed.', 'warning');
    }
  };

  const selectEngine = (provider: AiProviderId, label: string) => {
    setActiveProvider(provider);
    saveOpenJarvisConfig({
      baseUrl,
      model: selectedModel,
      provider,
    });
    if (provider === 'browser-edge' && edgeUnsupported) {
      showToast(
        'On-device AI is unsupported in this browser, so no model download is offered. Local Coach answers meanwhile.',
        'warning'
      );
    } else if (provider === 'gemini' && heliumStatus === 'offline-shield') {
      showToast(
        'Personal Assistant selected, but Strict Offline Shield still blocks cloud calls. Local fallback remains available.',
        'warning'
      );
    } else if (provider === 'gemini' && heliumStatus === 'needs-key') {
      showToast(
        'Personal Assistant selected. Add an API key below to use cloud reasoning; the local fallback works meanwhile.',
        'info'
      );
    } else {
      showToast(`${label} is now active across the whole app.`, 'success');
    }
  };

  const persistServerConfig = (nextUrl: string, nextModel: string, nextProvider?: AiProviderId) => {
    const providerToSave = nextProvider ?? activeProvider;
    saveOpenJarvisConfig({
      baseUrl: nextUrl,
      model: nextModel,
      provider: providerToSave,
    });
    setActiveProvider(providerToSave);
  };

  const handleSaveGeminiKey = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = keyInput.trim();
    if (clean.length < 16) {
      showToast('Paste a valid Gemini API key from Google AI Studio.', 'warning');
      return;
    }
    const actualStorageMode = saveGeminiApiKey(clean, keyStorageMode);
    if (actualStorageMode) setKeyStorageMode(actualStorageMode);
    setSavedKeyExists(true);
    // Do not keep the just-saved secret sitting in the input/DOM.
    setKeyInput('');
    setShowKey(false);
    setHeliumTestResult(null);
    // Saving a key never switches the selected engine; the user picks
    // Personal Assistant above when they want cloud reasoning.
    const saveMessage =
      actualStorageMode === 'persistent'
        ? 'Gemini API key saved encrypted in your workspace vault.'
        : keyStorageMode === 'persistent'
          ? 'Gemini API key kept in page memory only (lost on reload). Enable the workspace lock to save it encrypted on this device.'
          : 'Gemini API key kept in page memory only (lost on reload).';
    const engineNote =
      activeProvider === 'gemini'
        ? ''
        : ' Your selected engine is unchanged — pick Personal Assistant above when you want to use this key.';
    showToast(
      heliumStatus === 'offline-shield'
        ? `${saveMessage} Strict Offline Shield still blocks cloud calls until you turn it off.${engineNote}`
        : `${saveMessage}${engineNote}`,
      actualStorageMode === 'session' && keyStorageMode === 'persistent'
        ? 'warning'
        : 'success'
    );
  };

  const handleClearGeminiKey = () => {
    clearGeminiApiKey();
    setKeyInput('');
    setSavedKeyExists(false);
    setHeliumTestResult(null);
    void checkGeminiHeliumHealth(true);
    showToast('Removed your Gemini API key from memory and this browser.', 'info');
  };

  const handleTestGeminiHelium = async () => {
    setHeliumTesting(true);
    setHeliumTestResult(null);
    try {
      const res = await testGeminiApiKey(keyInput.trim() || undefined);
      setHeliumTestResult(res);
      showToast(res.message, res.ok ? 'success' : 'warning');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to test Personal Assistant.';
      setHeliumTestResult({ ok: false, latencyMs: 0, message });
      showToast(message, 'warning');
    } finally {
      setHeliumTesting(false);
    }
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
      persistServerConfig(baseUrl, nextModel);
      showToast(`Connected to ${result.service}.`, 'success');
    } else {
      showToast('Server not found yet. Open Setup Guides below for help.', 'warning');
    }
    setTesting(false);
  };

  const handleToggleLocalServerDefault = (checked: boolean) => {
    const nextProvider: AiProviderId = checked ? 'openjarvis' : 'gemini';
    persistServerConfig(baseUrl, selectedModel, nextProvider);
    showToast(
      checked
        ? 'Local Server is now active across Assistant, Overview, and Ask AI.'
        : 'Switched default back to Personal Assistant.',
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

  const heliumMeta = getGeminiStatusMeta(heliumStatus);
  const isLocalServerDefault = activeProvider === 'openjarvis';
  const trimmedKeyLength = keyInput.trim().length;
  const canSaveKey = trimmedKeyLength >= 16;
  // Testing an empty field is only meaningful against an already-saved key
  // or a configured server endpoint; the Shield blocks the call either way.
  const canTestKey =
    !heliumTesting &&
    heliumStatus !== 'offline-shield' &&
    (canSaveKey ||
      (trimmedKeyLength === 0 &&
        (savedKeyExists || heliumStatus === 'server-ready' || heliumStatus === 'checking')));
  const currentKeyStorageMode = savedKeyExists ? getGeminiKeyStorageMode() : null;
  const heliumDetail =
    heliumStatus === 'byok-ready'
      ? currentKeyStorageMode === 'persistent'
        ? 'Calling Personal Assistant directly with your key from the encrypted workspace vault.'
        : 'Calling Personal Assistant directly with your key kept in current page memory only (lost on reload).'
      : heliumStatus === 'needs-key'
        ? 'Cloud reasoning needs your API key below (or a configured server). The built-in Assistant and its local fallback still work without one.'
        : heliumMeta.detail;
  // Truthful Setup headline: only claim Server AI is ready when it is,
  // and never invite a switch to on-device AI this browser cannot run.
  const setupHeadline = edgeUnsupported
    ? 'On-device AI is unsupported in this browser, so its model download is hidden. The Assistant answers locally meanwhile; use Server AI, your own key, Local Coach, or a local server instead.'
    :
    heliumStatus === 'server-ready'
      ? 'Server AI is ready by default — no setup needed. Optionally switch to on-device AI for offline/private use, or add your own Gemini/API key.'
      : heliumStatus === 'byok-ready'
        ? 'Your own Gemini key is ready for cloud reasoning. Optionally switch to on-device AI for offline/private use.'
        : heliumStatus === 'offline-shield'
          ? 'Strict Offline Shield is on — cloud AI is paused and the Assistant answers locally. Optionally switch to on-device AI, or add your own Gemini/API key for later.'
          : heliumStatus === 'checking'
            ? 'Checking whether Server AI is ready — the Assistant answers locally meanwhile. Optionally switch to on-device AI for offline/private use, or add your own Gemini/API key.'
            : 'Server AI is not configured yet and no personal key is saved — the Assistant answers locally until you add a key below. Optionally switch to on-device AI for offline/private use.';

  const engineCards: Array<{
    id: AiProviderId;
    title: string;
    badge: string;
    desc: string;
    tone: 'ready' | 'warning' | 'offline' | 'local';
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'gemini',
      title: GEMINI_HELIUM_LABEL,
      badge: heliumMeta.shortLabel,
      desc:
        heliumStatus === 'offline-shield'
          ? 'Cloud reasoning is paused by Strict Offline Shield; the local fallback stays available.'
          : heliumStatus === 'needs-key'
            ? 'No server AI or personal key yet — add a key below for cloud reasoning; the local fallback works meanwhile.'
            : heliumStatus === 'checking'
              ? 'Checking whether Server AI is ready; the local fallback works meanwhile.'
              : 'Fast cloud reasoning, smart plans, YouTube & Notes analysis.',
      tone: heliumMeta.tone,
      icon: Sparkles,
    },
    {
      id: 'local-coach',
      title: 'Local Coach',
      badge: 'Offline',
      desc: 'Instant built-in planning & recall with zero network calls.',
      tone: 'local',
      icon: Bot,
    },
    {
      id: 'browser-edge',
      title: 'WebGPU Edge',
      badge: edgeUnsupported ? 'Unsupported' : edgeReady ? 'Ready' : 'Optional',
      desc: edgeUnsupported
        ? 'This browser cannot run WebGPU models, so no download is offered here.'
        : 'Run Gemma privately right inside your browser tab.',
      tone: edgeReady ? 'ready' : 'warning',
      icon: Cpu,
    },
    {
      id: 'openjarvis',
      title: 'Local Server',
      badge: probe?.ok ? 'Connected' : 'Desktop',
      desc: 'Connect OpenJarvis, Ollama, or LiteRT-LM on your PC.',
      tone: probe?.ok ? 'ready' : 'local',
      icon: PlugZap,
    },
  ];

  return (
    <section className="pr-ios-setup space-y-5">
      {/* Unified 3D 4-Engine Picker */}
      <div className="pr-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="pr-heading text-base font-bold text-ink sm:text-lg">
              Assistant Setup
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary leading-relaxed">
              The built-in Personal Assistant is your central manager everywhere. {setupHeadline}
            </p>
          </div>
          {onOpenAssistant && (
            <button
              type="button"
              onClick={onOpenAssistant}
              className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink hover:border-line-strong cursor-pointer"
            >
              <span>Open Assistant →</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {engineCards.map((card) => {
            const Icon = card.icon;
            const selected = activeProvider === card.id;
            const toneClasses =
              card.tone === 'ready'
                ? 'bg-recovery-soft text-recovery'
                : card.tone === 'warning'
                  ? 'bg-boards-soft text-boards'
                  : 'bg-surface-muted text-ink-secondary';
            return (
              <TiltCard3D key={card.id} maxTilt={4.5} className="rounded-[var(--radius-card)]">
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectEngine(card.id, card.title)}
                  className={`pr-card flex h-full w-full flex-col justify-between gap-2.5 p-3.5 text-left cursor-pointer ${
                    selected
                      ? 'border-primary bg-primary-soft/55 ring-1 ring-primary/35'
                      : 'bg-surface hover:border-line-strong'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2">
                      {card.id === 'gemini' ? (
                        <HeliumOrb3D size="sm" tone={heliumMeta.tone} />
                      ) : (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-surface-muted text-ink">
                          <Icon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        </span>
                      )}
                      <span className="text-xs font-semibold text-ink">{card.title}</span>
                    </span>
                    <span className={`pr-pill px-2 py-0.5 text-[10px] font-semibold ${toneClasses}`}>
                      {card.badge}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-ink-secondary">{card.desc}</p>
                  <span className={`text-[10.5px] font-semibold ${selected ? 'text-primary' : 'text-ink-muted'}`}>
                    {selected
                      ? card.id === 'gemini' && heliumStatus === 'offline-shield'
                        ? 'Selected engine · paused by Shield — Local Coach answers now'
                        : card.id === 'gemini' && heliumStatus === 'needs-key'
                          ? 'Selected engine · key needed for cloud — Local Coach answers now'
                          : card.id === 'gemini' && heliumStatus === 'checking'
                            ? 'Selected engine · checking… — Local Coach answers meanwhile'
                            : card.id === 'browser-edge' && edgeUnsupported
                              ? 'Selected engine · unsupported here — Local Coach answers now'
                              : card.id === 'browser-edge' && !edgeReady
                                ? 'Selected engine · model not loaded — Local Coach answers now'
                              : card.id === 'openjarvis' && !probe?.ok
                                ? 'Selected · connect a server below'
                                : 'Active everywhere'
                      : card.id === 'local-coach' &&
                          activeProvider === 'gemini' &&
                          (heliumStatus === 'offline-shield' || heliumStatus === 'needs-key')
                        ? 'Answering now as fallback · click to select'
                        : card.id === 'gemini' && heliumStatus === 'offline-shield'
                        ? 'Click to select · Shield still blocks cloud'
                        : card.id === 'gemini' && heliumStatus === 'needs-key'
                          ? 'Click to select · key needed for cloud'
                          : card.id === 'browser-edge' && edgeUnsupported
                            ? 'Unsupported on this browser'
                            : 'Click to activate'}
                  </span>
                </button>
              </TiltCard3D>
            );
          })}
        </div>
      </div>

      {/* Personal Assistant Configuration Card (Server + Encrypted Browser BYOK) */}
      <TiltCard3D maxTilt={2.2} glare={false} className="rounded-[var(--radius-panel)]">
        <div className="pr-panel p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <HeliumOrb3D size="md" tone={heliumMeta.tone} label="Personal Assistant 3D Core" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="pr-heading text-base font-bold text-ink sm:text-lg">
                    Personal Assistant
                  </h2>
                  <code className="rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                    {GEMINI_HELIUM_MODEL}
                  </code>
                </div>
                <p className="mt-0.5 text-xs text-ink-secondary leading-relaxed">
                  {heliumDetail}
                </p>
              </div>
            </div>
            <span
              className={`pr-pill inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold ${
                heliumMeta.tone === 'ready'
                  ? 'bg-recovery-soft text-recovery'
                  : heliumMeta.tone === 'warning'
                    ? 'bg-boards-soft text-boards'
                    : 'bg-surface-muted text-ink-secondary'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  heliumMeta.tone === 'ready'
                    ? 'bg-recovery'
                    : heliumMeta.tone === 'warning'
                      ? 'bg-boards'
                      : 'bg-ink-muted'
                }`}
                aria-hidden="true"
              />
              {heliumMeta.shortLabel}
            </span>
          </div>

          <form onSubmit={handleSaveGeminiKey} className="space-y-2.5">
            <label className="block space-y-1 text-xs text-ink-secondary">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <KeyRound className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Personal Gemini API Key (optional · memory or encrypted vault only)</span>
              </span>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <input
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    placeholder={
                      savedKeyExists
                        ? 'Current key hidden — paste a new key to replace it'
                        : 'Paste your AIza… key from Google AI Studio'
                    }
                    aria-label="Personal Gemini API key"
                    aria-describedby="gemini-key-hint"
                    className="pr-control min-h-[52px] w-full px-3 pr-16 py-2 font-mono text-sm sm:text-xs"
                  />
                  <button
                    type="button"
                    disabled={!keyInput}
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={!canSaveKey}
                  title={canSaveKey ? undefined : 'Paste a key of at least 16 characters to save it'}
                  className="pr-btn-radius inline-flex min-h-[44px] items-center justify-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{savedKeyExists ? 'Update Key' : 'Save Key'}</span>
                </button>
                <button
                  type="button"
                  disabled={!canTestKey}
                  title={
                    canTestKey
                      ? undefined
                      : heliumStatus === 'offline-shield'
                        ? 'Strict Offline Shield blocks connection tests'
                        : 'Paste a key of at least 16 characters, or save one first'
                  }
                  onClick={() => void handleTestGeminiHelium()}
                  className="pr-btn-radius inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-line-strong disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  {heliumTesting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Activity className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  )}
                  <span>{heliumTesting ? 'Testing…' : 'Test connection'}</span>
                </button>
                {savedKeyExists && (
                  <button
                    type="button"
                    onClick={handleClearGeminiKey}
                    aria-label="Remove saved Gemini key"
                    title="Remove saved key from this browser"
                    className="pr-btn-radius inline-flex min-h-[44px] items-center justify-center gap-1 border border-alert/35 bg-alert-soft/50 px-3 py-2 text-xs font-semibold text-alert hover:bg-alert-soft cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sm:hidden">Remove</span>
                  </button>
                )}
              </div>
            </label>
            <p id="gemini-key-hint" className="text-[11px] leading-relaxed text-ink-muted">
              {heliumStatus === 'offline-shield'
                ? 'Strict Offline Shield blocks cloud calls and connection tests. You can still save, replace, or remove a key locally; it will only be used after you turn the Shield off.'
                : trimmedKeyLength > 0 && !canSaveKey
                  ? 'That key looks too short — paste the full key (at least 16 characters) to enable Save and Test.'
                  : savedKeyExists && trimmedKeyLength === 0
                    ? 'A key is already saved and stays hidden. Leave this blank to test the saved key, or paste a new key to replace it.'
                    : heliumStatus === 'server-ready' && trimmedKeyLength === 0
                      ? 'No personal key is needed right now — Test checks the configured server. Paste a key only if you want to use your own.'
                      : 'Paste a key to enable Save and Test. No key is required to use the Assistant’s local fallback.'}
            </p>

            <fieldset className="space-y-1.5">
              <legend className="text-[11px] font-medium text-ink-secondary">
                How should this key be stored?
              </legend>
              <label className="flex min-h-[44px] items-center gap-2 text-[11px] text-ink-secondary cursor-pointer">
                <input
                  type="radio"
                  name="gemini-key-storage"
                  checked={keyStorageMode === 'session'}
                  onChange={() => setKeyStorageMode('session')}
                  className="mt-0.5 accent-primary"
                />
                <span>
                  <strong className="text-ink">This page session only</strong> — kept in
                  memory only and lost on reload or when the tab closes. Recommended
                  when workspace lock is off.
                </span>
              </label>
              <label
                className={`flex min-h-[44px] items-center gap-2 text-[11px] text-ink-secondary ${
                  keyStorageEncrypted ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                }`}
              >
                <input
                  type="radio"
                  name="gemini-key-storage"
                  checked={keyStorageMode === 'persistent'}
                  disabled={!keyStorageEncrypted}
                  onChange={() => setKeyStorageMode('persistent')}
                  className="mt-0.5 accent-primary"
                />
                <span>
                  <strong className="text-ink">Save encrypted on this device</strong> —{' '}
                  {keyStorageEncrypted
                    ? 'AES-256-GCM encrypted in your workspace vault.'
                    : 'requires the workspace lock. Without it, your key stays in page memory only and is never written to browser storage. Enable the lock in Customize → Privacy first.'}
                </span>
              </label>
            </fieldset>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span>
                Your key stays inside this browser and is never included in backups or exports. It calls{' '}
                <code className="font-mono text-ink-secondary">generativelanguage.googleapis.com</code> directly.
              </span>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1 px-2 font-medium text-primary hover:underline whitespace-nowrap"
              >
                Get free API key <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </form>

          {heliumTestResult && (
            <div
              role={heliumTestResult.ok ? 'status' : 'alert'}
              className={`pr-card px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                heliumTestResult.ok
                  ? 'border-recovery/40 bg-recovery-soft/45 text-recovery'
                  : 'border-alert/35 bg-alert-soft/55 text-alert'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                {heliumTestResult.ok && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {heliumTestResult.message}
              </span>
              {heliumTestResult.latencyMs > 0 && (
                <span className="font-mono text-[11px] tabular-nums opacity-85">
                  {heliumTestResult.latencyMs}ms
                </span>
              )}
            </div>
          )}
        </div>
      </TiltCard3D>

      {/* Option 1: On-Device AI. When this browser cannot run WebGPU
          models, hide the model download entirely instead of showing a
          large download beside an "unsupported" label. */}
      {edgeUnsupported ? (
        <div className="pr-panel p-4 sm:p-5 space-y-3">
          <h2 className="pr-heading text-base font-bold text-ink sm:text-lg">
            On-Device AI — unsupported in this browser
          </h2>
          <p className="text-xs leading-relaxed text-ink-secondary">
            This browser or device does not expose WebGPU, which the on-device
            model needs to run. The model download is hidden because the model
            could not run here even after downloading.
            {edgeSnap.savedModels.length > 0
              ? ' A model saved earlier stays in browser storage, but it cannot run in this browser.'
              : ''}{' '}
            Local Coach answers meanwhile, or use Server AI, your own Gemini
            key, or a local server below.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => selectEngine('local-coach', 'Local Coach')}
              className="pr-pill inline-flex min-h-[44px] items-center border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
            >
              Use Local Coach
            </button>
            {onOpenAssistant && (
              <button
                type="button"
                onClick={onOpenAssistant}
                className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-line-strong cursor-pointer"
              >
                Open Assistant →
              </button>
            )}
          </div>
        </div>
      ) : (
        <WebEdgePanel onOpenAssistant={onOpenAssistant} />
      )}

      {/* Option 2: Connect a Computer (Optional) */}
      <div className="pr-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="pr-heading text-base font-bold text-ink sm:text-lg">
              Connect a Computer (Optional)
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary leading-relaxed">
              Running OpenJarvis, Ollama, or LiteRT-LM on a laptop or desktop? Connect it here for local server inference.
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
        <div className="pr-scroll-x pr-segmented inline-flex max-w-full items-center gap-0.5 rounded-full p-1">
          {SERVER_PRESETS.map((preset) => {
            const active = baseUrl === preset.url;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setBaseUrl(preset.url);
                  persistServerConfig(preset.url, selectedModel);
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
            onBlur={() => persistServerConfig(baseUrl, selectedModel)}
            placeholder="http://127.0.0.1:8000"
            aria-label="Local AI server address"
            className="pr-control min-h-[44px] flex-1 px-3 py-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => void handleTestConnection()}
            disabled={testing}
            className="pr-btn-radius inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
                  persistServerConfig(baseUrl, e.target.value);
                }}
                className="pr-control min-h-[44px] w-full px-3 py-2 font-mono text-xs"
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
                  persistServerConfig(baseUrl, e.target.value);
                }}
                placeholder="Auto-picked once connected"
                className="pr-control min-h-[44px] w-full px-3 py-2 text-xs"
              />
            )}
          </label>

          <div className="flex flex-col justify-end">
            <label className="pr-card flex min-h-[44px] items-center gap-2.5 bg-canvas px-3 py-2 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={isLocalServerDefault}
                onChange={(e) => handleToggleLocalServerDefault(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              <span className="font-medium text-ink">Use Local Server as default engine</span>
            </label>
          </div>
        </div>

        {probe && !probe.ok && probe.error && (
          <div className="pr-card border-alert/35 bg-alert-soft/60 p-3 text-xs text-alert space-y-1">
            <p className="font-semibold">Couldn&apos;t find a running server at that address.</p>
            <p className="leading-relaxed">{probe.error}</p>
            <p className="text-[11px] opacity-90">
              You can keep using <strong className="underline">Personal Assistant</strong> or{' '}
              <strong className="underline">Local Coach</strong> right now.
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
            Built-in <strong className="text-ink">Local Coach</strong>,{' '}
            <strong className="text-ink">Notebook</strong>, and on-device models work 100% free with zero account.{' '}
            <strong className="text-ink">Personal Assistant</strong> works via server config or your own encrypted Google AI Studio key.
          </span>
        </p>
      </div>

      {/* Single quiet collapsible section for installs, exports & developer tools */}
      <details className="pr-panel p-4 sm:p-5 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-ink">
          <span>Local server &amp; study-pack guides</span>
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
                rel="noopener noreferrer"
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

          {/* Linked AI (MCP) lives with the other privacy controls. */}
          <p className="border-t border-line pt-4 text-[11px] text-ink-muted">
            Linked AI (MCP) is managed separately in Customize → Privacy → Linked AI (MCP).
          </p>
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
      </details>
    </section>
  );
}
