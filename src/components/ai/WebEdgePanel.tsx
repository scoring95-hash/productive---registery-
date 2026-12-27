import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  HelpCircle,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Tablet,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadOpenJarvisConfig, saveOpenJarvisConfig } from '../../utils/openJarvis';
import {
  cancelWebEdgeLoad,
  checkWebGpuSupport,
  deleteCachedWebEdgeModel,
  exportCachedWebEdgeModel,
  formatBytesMb,
  getModelCacheKey,
  getWebEdgeSnapshot,
  loadWebEdgeModel,
  refreshSavedWebEdgeModels,
  subscribeWebEdge,
  unloadWebEdgeModel,
  WEB_EDGE_PRESETS,
  WebEdgeModelPresetId,
  WebEdgeSnapshot,
} from '../../utils/webEdgeAI';

function formatEta(sec: number | null): string | null {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return null;
  if (sec < 60) return `~${sec}s left`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `~${m}m ${s}s left`;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function WebEdgePanel({
  onOpenAssistant,
}: {
  onOpenAssistant?: () => void;
}) {
  const { showToast } = useStudy();
  const [snap, setSnap] = useState<WebEdgeSnapshot>(() => getWebEdgeSnapshot());
  const [selectedPreset, setSelectedPreset] = useState<WebEdgeModelPresetId>('gemma-4-e2b-web');
  const [customUrl, setCustomUrl] = useState('');
  const [hfToken, setHfToken] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [savePickedCopy, setSavePickedCopy] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = subscribeWebEdge(() => setSnap(getWebEdgeSnapshot()));
    void checkWebGpuSupport();
    void refreshSavedWebEdgeModels();
    return unsub;
  }, []);

  useEffect(() => {
    if (!confirmDeleteKey) return;
    const t = window.setTimeout(() => setConfirmDeleteKey(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmDeleteKey]);

  const activePreset = WEB_EDGE_PRESETS.find((p) => p.id === selectedPreset) || WEB_EDGE_PRESETS[0];
  const isLoading =
    snap.status === 'checking' || snap.status === 'downloading' || snap.status === 'initializing';

  const selectedCacheKey =
    selectedPreset === 'gemma-4-e2b-web'
      ? 'gemma-4-e2b-web'
      : selectedPreset === 'custom-url' && customUrl.trim()
        ? getModelCacheKey(customUrl.trim())
        : null;

  const isSelectedSaved = Boolean(
    selectedCacheKey && snap.savedModels.some((m) => m.key === selectedCacheKey)
  );

  const storagePct =
    snap.storageInfo.quotaBytes > 0
      ? Math.min(100, Math.max(1, Math.round((snap.storageInfo.usedBytes / snap.storageInfo.quotaBytes) * 100)))
      : 0;

  const etaText = formatEta(snap.etaSec);
  const speedText =
    snap.speedBps && snap.speedBps > 0
      ? `${(snap.speedBps / (1024 * 1024)).toFixed(1)} MB/s`
      : null;

  const switchToLocalCoach = () => {
    const cfg = loadOpenJarvisConfig();
    saveOpenJarvisConfig({ ...cfg, provider: 'local-coach' });
    showToast('Switched Assistant to Local Coach (instant & free).', 'info');
    onOpenAssistant?.();
  };

  const acceptFile = (file: File | null) => {
    if (!file) return;
    if (!/\.litertlm$/i.test(file.name)) {
      showToast('Please select a valid .litertlm model file.', 'warning');
      return;
    }
    setSelectedFile(file);
    setSelectedPreset('local-file');
    showToast(`Selected ${file.name} (${formatBytesMb(file.size)})`, 'info');
  };

  const handleLoad = async () => {
    if (selectedPreset === 'local-file') {
      if (!selectedFile) {
        fileInputRef.current?.click();
        return;
      }
      const ok = await loadWebEdgeModel({
        source: selectedFile,
        label: selectedFile.name.replace(/\.litertlm$/i, ''),
        saveLocalCopy: savePickedCopy,
      });
      if (ok) {
        const cfg = loadOpenJarvisConfig();
        saveOpenJarvisConfig({ ...cfg, provider: 'browser-edge' });
        showToast(
          savePickedCopy
            ? 'Saved to browser storage and ready to chat offline!'
            : 'Model ready! Switched Assistant to On-Device.',
          'success'
        );
      }
      return;
    }

    const url =
      selectedPreset === 'custom-url' ? customUrl.trim() : activePreset.url || '';
    if (!url) {
      showToast('Enter a valid .litertlm URL or hf:// path first.', 'warning');
      return;
    }
    const label =
      selectedPreset === 'gemma-4-e2b-web'
        ? 'Gemma 4 E2B Web'
        : url.split('/').pop()?.replace(/\.litertlm$/i, '') || 'Custom Model';

    const ok = await loadWebEdgeModel({
      source: url,
      label,
      cacheKey: selectedPreset === 'gemma-4-e2b-web' ? 'gemma-4-e2b-web' : undefined,
      accessToken: selectedPreset === 'custom-url' ? hfToken : undefined,
    });
    if (ok) {
      const cfg = loadOpenJarvisConfig();
      saveOpenJarvisConfig({ ...cfg, provider: 'browser-edge' });
      showToast(
        isSelectedSaved
          ? `${label} loaded offline from local storage!`
          : `${label} saved locally and ready to chat!`,
        'success'
      );
    }
  };

  const handleLoadSaved = async (key: string, label: string, sourceUrl?: string) => {
    const ok = await loadWebEdgeModel({
      source: sourceUrl || `saved://${key}`,
      label,
      cacheKey: key,
    });
    if (ok) {
      const cfg = loadOpenJarvisConfig();
      saveOpenJarvisConfig({ ...cfg, provider: 'browser-edge' });
      showToast(`${label} loaded offline — no download needed!`, 'success');
    }
  };

  const handleDeleteSaved = async (key: string, label: string) => {
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    setConfirmDeleteKey(null);
    await deleteCachedWebEdgeModel(key);
    showToast(`Deleted ${label} from local storage.`, 'info');
  };

  const handleExportSaved = async (key: string, label: string) => {
    const ok = await exportCachedWebEdgeModel(key);
    if (ok) {
      showToast(`Saving a .litertlm copy of ${label} to Downloads.`, 'success');
    } else {
      showToast('Saved file not found in browser storage.', 'warning');
    }
  };

  return (
    <div className="pr-panel p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-recovery">
            Private · Free · Offline After First Download
          </p>
          <h2 className="pr-heading mt-0.5 text-base font-bold text-ink sm:text-lg flex items-center gap-2">
            <Tablet className="h-4 w-4 text-primary shrink-0" />
            On-Device AI (Inside Your Browser)
          </h2>
          <p className="mt-0.5 text-xs text-ink-secondary">
            Download a model once and it stays saved as a file on this device — no PC, no account, and no re-downloading.
          </p>
        </div>

        <span
          className={`pr-pill shrink-0 inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-semibold ${
            snap.status === 'ready'
              ? 'border-recovery/40 bg-recovery/10 text-recovery'
              : snap.webGpuSupported === true
                ? 'border-primary/40 bg-primary-soft/50 text-primary'
                : snap.webGpuSupported === false
                  ? 'border-alert/40 bg-alert-soft text-alert'
                  : 'border-line bg-canvas text-ink-secondary'
          }`}
        >
          {snap.status === 'ready' ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" /> Ready Offline
            </>
          ) : snap.webGpuSupported === true ? (
            <>
              <Zap className="h-3.5 w-3.5" /> Device Ready
            </>
          ) : snap.webGpuSupported === false ? (
            <>
              <Cpu className="h-3.5 w-3.5" /> Unsupported Browser
            </>
          ) : (
            'Checking device…'
          )}
        </span>
      </div>

      {/* Model Selector Cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {WEB_EDGE_PRESETS.map((p) => {
          const active = selectedPreset === p.id;
          const isPresetSaved =
            p.id === 'gemma-4-e2b-web' &&
            snap.savedModels.some((m) => m.key === 'gemma-4-e2b-web');
          return (
            <button
              key={p.id}
              type="button"
              disabled={isLoading}
              onClick={() => setSelectedPreset(p.id)}
              className={`pr-card p-3 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                active
                  ? 'border-primary ring-1 ring-primary bg-primary-soft/50 text-ink'
                  : 'bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-ink leading-snug">
                  {p.id === 'gemma-4-e2b-web'
                    ? 'Gemma 4 E2B (Recommended)'
                    : p.id === 'local-file'
                      ? 'Use Your Own File'
                      : 'Custom Model Link'}
                </span>
                {active && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-block rounded-full bg-surface-muted px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                  {p.sizeHint}
                </span>
                {isPresetSaved && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-recovery/40 bg-recovery/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-recovery">
                    <HardDrive className="h-2.5 w-2.5" /> Saved
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-ink-secondary">
                {p.id === 'gemma-4-e2b-web'
                  ? 'Best balance of smart replies & speed. No login required.'
                  : p.id === 'local-file'
                    ? 'Pick or drop any downloaded .litertlm file (e.g. Gemma 3 270M or 1B).'
                    : 'Paste a direct .litertlm download link or Hugging Face repo.'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Primary Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {isLoading ? (
            <button
              type="button"
              onClick={cancelWebEdgeLoad}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-alert bg-alert-soft px-4 py-2 text-xs font-semibold text-alert cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" /> Cancel
            </button>
          ) : snap.status === 'ready' ? (
            <>
              {onOpenAssistant && (
                <button
                  type="button"
                  onClick={() => {
                    const cfg = loadOpenJarvisConfig();
                    saveOpenJarvisConfig({ ...cfg, provider: 'browser-edge' });
                    onOpenAssistant();
                  }}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5" /> Chat With {snap.loadedLabel} →
                </button>
              )}
              <button
                type="button"
                onClick={() => void unloadWebEdgeModel()}
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:text-alert cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Free RAM
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleLoad()}
              disabled={snap.webGpuSupported === false}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
            >
              {isSelectedSaved ? (
                <Play className="h-3.5 w-3.5 fill-current" />
              ) : (
                <HardDrive className="h-3.5 w-3.5" />
              )}
              <span>
                {selectedPreset === 'local-file'
                  ? selectedFile
                    ? savePickedCopy
                      ? 'Save & Load File'
                      : 'Load File'
                    : 'Choose .litertlm File'
                  : isSelectedSaved
                    ? 'Load Saved Model'
                    : 'Download Once & Save'}
              </span>
            </button>
          )}
        </div>

        {/* Compact Storage Meter */}
        {snap.storageInfo.supported && snap.storageInfo.quotaBytes > 0 && (
          <div className="min-w-[180px] flex-1 max-w-xs space-y-1">
            <div className="flex items-center justify-between text-[10px] text-ink-muted font-mono">
              <span>
                Storage: {formatBytesMb(snap.storageInfo.usedBytes)} / {formatBytesMb(snap.storageInfo.quotaBytes)}
              </span>
              {snap.storageInfo.persisted && (
                <span className="text-recovery font-semibold">Protected</span>
              )}
            </div>
            <div className="pr-progress-track h-1 w-full">
              <div
                className="h-full rounded-full bg-primary/75 transition-all duration-300"
                style={{ width: `${storagePct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Unsupported Browser Fallback */}
      {snap.webGpuSupported === false && (
        <div className="pr-card border-alert/35 bg-alert-soft/60 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <p className="text-alert leading-snug max-w-xl">
            {snap.webGpuDetail || 'This browser does not support WebGPU on-device models yet. Try Chrome on Android 12+ or desktop.'}
          </p>
          {onOpenAssistant && (
            <button
              type="button"
              onClick={switchToLocalCoach}
              className="pr-btn-radius shrink-0 border border-primary bg-surface px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
            >
              Use Local Coach Instead
            </button>
          )}
        </div>
      )}

      {/* Drag-and-drop File Picker */}
      {selectedPreset === 'local-file' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const f = e.dataTransfer.files?.[0] || null;
            acceptFile(f);
          }}
          className={`pr-card p-3.5 space-y-2.5 text-xs transition-colors border-dashed ${
            isDragging
              ? 'border-primary bg-primary-soft/45'
              : 'bg-canvas border-line-strong'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".litertlm"
            className="hidden"
            onChange={(e) => acceptFile(e.target.files?.[0] || null)}
          />
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Upload className="h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="font-semibold text-ink truncate">
                  {selectedFile
                    ? `${selectedFile.name} (${formatBytesMb(selectedFile.size)})`
                    : 'Drop a .litertlm file here, or choose from device'}
                </p>
                <p className="text-[11px] text-ink-muted">
                  On 8 GB tablets, models under 2 GB feel fastest.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-primary cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{selectedFile ? 'Change File' : 'Browse'}</span>
            </button>
          </div>
          {snap.storageInfo.supported && (
            <label className="inline-flex items-center gap-2 text-[11px] text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={savePickedCopy}
                onChange={(e) => setSavePickedCopy(e.target.checked)}
                className="accent-[var(--accent-primary)]"
              />
              <span>Keep a copy saved in this browser so I don&apos;t have to pick it again</span>
            </label>
          )}
        </div>
      )}

      {/* Custom URL Input */}
      {selectedPreset === 'custom-url' && (
        <div className="pr-card bg-canvas p-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Direct <code className="font-mono">.litertlm</code> URL or <code className="font-mono">hf://</code> path</span>
            <input
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://.../model.litertlm"
              className="pr-control w-full px-3 py-2 font-mono text-xs"
            />
          </label>
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Hugging Face Token (optional, never saved)</span>
            <input
              type="password"
              value={hfToken}
              onChange={(e) => setHfToken(e.target.value)}
              placeholder="Only for gated models"
              autoComplete="off"
              className="pr-control w-full px-3 py-2 text-xs"
            />
          </label>
        </div>
      )}

      {/* Saved Models List */}
      {snap.savedModels.length > 0 && (
        <div className="pr-card bg-canvas p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-ink inline-flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5 text-recovery" />
              Saved on This Device ({snap.savedModels.length})
            </p>
            <span className="text-[10px] text-ink-muted">1-tap offline load</span>
          </div>
          <div className="space-y-1.5">
            {snap.savedModels.map((m) => {
              const isActive = snap.status === 'ready' && snap.loadedLabel === m.label;
              const confirming = confirmDeleteKey === m.key;
              return (
                <div
                  key={m.key}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 ${
                    isActive
                      ? 'border-recovery/45 bg-recovery/5'
                      : 'border-line bg-surface'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-ink truncate">{m.label}</p>
                    <p className="font-mono text-[10px] text-ink-muted">
                      {formatBytesMb(m.bytes)}
                      {m.savedAt ? ` · Saved ${formatShortDate(m.savedAt)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!isActive && (
                      <button
                        type="button"
                        disabled={isLoading || snap.webGpuSupported === false}
                        onClick={() => void handleLoadSaved(m.key, m.label, m.sourceUrl)}
                        className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft/60 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="h-3 w-3 fill-current" /> Load
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleExportSaved(m.key, m.label)}
                      title="Save a copy to your Downloads folder"
                      aria-label={`Save ${m.label} file to Downloads`}
                      className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-canvas px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      <span className="hidden sm:inline">Save Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSaved(m.key, m.label)}
                      title={confirming ? 'Click again to delete permanently' : 'Delete from local storage'}
                      aria-label={`Delete ${m.label} from local storage`}
                      className={`pr-btn-radius inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        confirming
                          ? 'border-alert bg-alert text-alert-ink'
                          : 'border-line bg-canvas text-ink-secondary hover:border-alert hover:text-alert'
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                      {confirming && <span>Confirm</span>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Progress Card (with speed & ETA) */}
      {(isLoading || snap.message) && (
        <div className="pr-card bg-canvas p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-ink font-medium">
              {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
              {snap.message}
            </span>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
              {speedText && isLoading && <span className="text-ink-muted">{speedText}</span>}
              {etaText && isLoading && <span className="text-ink-muted">{etaText}</span>}
              {snap.progressPct !== null && (
                <span className="font-semibold text-primary">{snap.progressPct}%</span>
              )}
            </div>
          </div>
          {isLoading && (
            <div className="pr-progress-track h-1.5 w-full">
              <div
                className="h-full rounded-full bg-primary transition-all duration-200"
                style={{ width: `${snap.progressPct ?? 12}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Actionable Error Card */}
      {snap.error && (
        <div className="pr-card border-alert/40 bg-alert-soft p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <p className="text-alert leading-snug max-w-xl">{snap.error}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {snap.webGpuSupported !== false && (
              <button
                type="button"
                onClick={() => void handleLoad()}
                className="pr-btn-radius inline-flex items-center gap-1 border border-alert/40 bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:border-alert cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" /> Retry
              </button>
            )}
            {onOpenAssistant && (
              <button
                type="button"
                onClick={switchToLocalCoach}
                className="pr-btn-radius border border-primary bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-primary cursor-pointer"
              >
                Use Local Coach
              </button>
            )}
          </div>
        </div>
      )}

      {/* Subtle Collapsible Help */}
      <details className="border-t border-line pt-2.5 text-xs group">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-medium text-ink-muted hover:text-ink">
          <HelpCircle className="h-3.5 w-3.5" />
          <span>How storage &amp; tablet performance work</span>
          <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px] text-ink-secondary leading-relaxed">
          <div className="pr-card bg-canvas p-2.5">
            <strong className="text-ink">Why not localStorage?</strong> Regular <code className="font-mono">localStorage</code> caps at ~5 MB. Models are saved in browser file storage (OPFS), which holds gigabytes privately on your device.
          </div>
          <div className="pr-card bg-canvas p-2.5">
            <strong className="text-ink">Close extra tabs first.</strong> An 8 GB Android tablet runs Gemma smoothest when other heavy Chrome tabs are closed before loading.
          </div>
          <div className="pr-card bg-canvas p-2.5">
            <strong className="text-ink">Keep a backup file.</strong> Use <strong className="text-ink">Save Copy</strong> on any saved model to copy the <code className="font-mono">.litertlm</code> file into your Downloads folder.
          </div>
        </div>
      </details>
    </div>
  );
}
