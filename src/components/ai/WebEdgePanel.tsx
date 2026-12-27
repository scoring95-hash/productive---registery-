import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FolderOpen,
  HardDrive,
  Loader2,
  Square,
  Tablet,
  Trash2,
  Zap,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { loadOpenJarvisConfig, saveOpenJarvisConfig } from '../../utils/openJarvis';
import {
  cancelWebEdgeLoad,
  checkWebGpuSupport,
  formatBytesMb,
  getWebEdgeSnapshot,
  loadWebEdgeModel,
  subscribeWebEdge,
  unloadWebEdgeModel,
  WEB_EDGE_PRESETS,
  WebEdgeModelPresetId,
  WebEdgeSnapshot,
} from '../../utils/webEdgeAI';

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = subscribeWebEdge(() => setSnap(getWebEdgeSnapshot()));
    void checkWebGpuSupport();
    return unsub;
  }, []);

  const activePreset = WEB_EDGE_PRESETS.find((p) => p.id === selectedPreset) || WEB_EDGE_PRESETS[0];
  const isLoading =
    snap.status === 'checking' || snap.status === 'downloading' || snap.status === 'initializing';

  const handleLoad = async () => {
    if (selectedPreset === 'local-file') {
      if (!selectedFile) {
        fileInputRef.current?.click();
        return;
      }
      const ok = await loadWebEdgeModel({
        source: selectedFile,
        label: selectedFile.name.replace(/\.litertlm$/i, ''),
      });
      if (ok) {
        const cfg = loadOpenJarvisConfig();
        saveOpenJarvisConfig({ ...cfg, provider: 'browser-edge' });
        showToast('Model ready on your tablet! Switched Assistant to On-Device.', 'success');
      }
      return;
    }

    const url =
      selectedPreset === 'custom-url' ? customUrl.trim() : activePreset.url || '';
    if (!url) {
      showToast('Enter a valid .litertlm URL or hf:// repo path first.', 'warning');
      return;
    }
    const label =
      selectedPreset === 'gemma-4-e2b-web'
        ? 'Gemma 4 E2B Web'
        : url.split('/').pop()?.replace(/\.litertlm$/i, '') || 'Custom LiteRT Model';

    const ok = await loadWebEdgeModel({
      source: url,
      label,
      accessToken: selectedPreset === 'custom-url' ? hfToken : undefined,
    });
    if (ok) {
      const cfg = loadOpenJarvisConfig();
      saveOpenJarvisConfig({ ...cfg, provider: 'browser-edge' });
      showToast(`${label} ready on your tablet!`, 'success');
    }
  };

  return (
    <div className="pr-panel p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-recovery">
            Best for Android Tablets (8 GB+ RAM) · Zero PC Needed · Free
          </p>
          <h2 className="pr-heading text-base font-bold text-ink sm:text-lg flex items-center gap-2">
            <Tablet className="h-4 w-4 text-primary shrink-0" />
            Run Gemma Directly Inside Your Tablet Browser
          </h2>
          <p className="mt-0.5 text-xs text-ink-secondary">
            Uses Google AI Edge’s official WebGPU runtime (<code className="font-mono text-[11px]">@litert-lm/core</code>) to run the same <code className="font-mono text-[11px]">.litertlm</code> models right in Chrome — no Python, no PC, no API fees.
          </p>
        </div>

        <span
          className={`pr-pill inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-semibold ${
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
              <CheckCircle2 className="h-3.5 w-3.5" /> Loaded · Ready
            </>
          ) : snap.webGpuSupported === true ? (
            <>
              <Zap className="h-3.5 w-3.5" /> WebGPU Ready
            </>
          ) : snap.webGpuSupported === false ? (
            <>
              <Cpu className="h-3.5 w-3.5" /> WebGPU Unavailable
            </>
          ) : (
            'Checking GPU…'
          )}
        </span>
      </div>

      {snap.webGpuSupported === false && snap.webGpuDetail && (
        <p className="pr-card border-alert/35 bg-alert-soft/60 px-3 py-2 text-xs text-alert">
          {snap.webGpuDetail}
        </p>
      )}

      {/* Model Selector Cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {WEB_EDGE_PRESETS.map((p) => {
          const active = selectedPreset === p.id;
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
                <span className="text-xs font-semibold text-ink">{p.label}</span>
                {active && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />}
              </div>
              <span className="mt-1 inline-block rounded-full bg-surface-muted px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                {p.sizeHint}
              </span>
              <p className="mt-1.5 text-[11px] leading-snug text-ink-secondary">{p.note}</p>
            </button>
          );
        })}
      </div>

      {/* Conditional Local File Picker */}
      {selectedPreset === 'local-file' && (
        <div className="pr-card bg-canvas p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <input
            ref={fileInputRef}
            type="file"
            accept=".litertlm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setSelectedFile(f);
              if (f) showToast(`Selected ${f.name} (${formatBytesMb(f.size)})`, 'info');
            }}
          />
          <div className="min-w-0">
            <p className="font-semibold text-ink truncate">
              {selectedFile
                ? `${selectedFile.name} (${formatBytesMb(selectedFile.size)})`
                : 'No .litertlm file chosen yet'}
            </p>
            <p className="text-[11px] text-ink-muted">
              Tip: On an 8 GB tab, files under ~2 GB run smoothest (e.g. Gemma 3 270M or 1B INT4).
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-primary cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>{selectedFile ? 'Change File' : 'Choose File'}</span>
          </button>
        </div>
      )}

      {/* Conditional Custom URL + Optional Token */}
      {selectedPreset === 'custom-url' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Model URL or <code className="font-mono">hf://</code> repo</span>
            <input
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="hf://litert-community/Gemma3-1B-IT"
              className="pr-control w-full px-3 py-2 font-mono text-xs"
            />
          </label>
          <label className="space-y-1 text-xs text-ink-secondary">
            <span>Hugging Face Token (optional, memory-only)</span>
            <input
              type="password"
              value={hfToken}
              onChange={(e) => setHfToken(e.target.value)}
              placeholder="Only needed for gated models"
              autoComplete="off"
              className="pr-control w-full px-3 py-2 text-xs"
            />
          </label>
        </div>
      )}

      {/* Action Row & Live Progress */}
      <div className="flex flex-wrap items-center gap-2">
        {isLoading ? (
          <button
            type="button"
            onClick={cancelWebEdgeLoad}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-alert bg-alert-soft px-4 py-2 text-xs font-semibold text-alert cursor-pointer"
          >
            <Square className="h-3 w-3 fill-current" /> Cancel Download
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
              <Trash2 className="h-3.5 w-3.5" /> Unload &amp; Free RAM
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void handleLoad()}
            disabled={snap.webGpuSupported === false}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
          >
            <HardDrive className="h-3.5 w-3.5" />
            <span>
              {selectedPreset === 'local-file'
                ? selectedFile
                  ? 'Load Selected File'
                  : 'Pick .litertlm File'
                : 'Load Model in Browser'}
            </span>
          </button>
        )}

        <span className="text-[11px] text-ink-muted">
          8 GB RAM tip: close extra browser tabs before loading · stays cached in Chrome after first download.
        </span>
      </div>

      {/* Download / Init Progress */}
      {(isLoading || snap.message) && (
        <div className="pr-card bg-canvas p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-ink font-medium">
              {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
              {snap.message}
            </span>
            {snap.progressPct !== null && (
              <span className="font-mono text-[11px] text-primary tabular-nums">
                {snap.progressPct}%
              </span>
            )}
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

      {snap.error && (
        <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
          {snap.error}
        </p>
      )}
    </div>
  );
}
