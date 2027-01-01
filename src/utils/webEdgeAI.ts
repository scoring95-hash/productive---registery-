import {
  deleteSavedModel,
  downloadUrlToLocalCache,
  exportSavedModelToDownloads,
  getSavedModelFile,
  getStorageEstimate,
  isOpfsSupported,
  listSavedModelRecords,
  SavedModelRecord,
  saveFileToLocalCache,
  StorageEstimateInfo,
  syncSavedModels,
} from './modelFileCache';
import { isStrictOfflineEnabled } from './privacyCrypto';

export type WebEdgeStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'initializing'
  | 'ready'
  | 'error';

export type WebEdgeModelPresetId = 'gemma-4-e2b-web' | 'local-file' | 'custom-url';

export interface WebEdgePreset {
  id: WebEdgeModelPresetId;
  label: string;
  sizeHint: string;
  note: string;
  url?: string;
}

export const LITERT_LM_WEB_VERSION = '0.21.0';
export const LITERT_LM_CDN_URL = `https://cdn.jsdelivr.net/npm/@litert-lm/core@${LITERT_LM_WEB_VERSION}/+esm`;

export const WEB_EDGE_PRESETS: WebEdgePreset[] = [
  {
    id: 'gemma-4-e2b-web',
    label: 'Gemma 4 E2B Web (Recommended)',
    sizeHint: '1.91 GB · Public',
    note: 'Official Google AI Edge web model. No Hugging Face login needed; cached in Chrome after first download.',
    url: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-web.litertlm',
  },
  {
    id: 'local-file',
    label: 'Pick .litertlm File From Tablet',
    sizeHint: 'Any size · Offline',
    note: 'Already downloaded a lighter model (e.g. Gemma 3 270M — 290 MB, or Gemma 3 1B — 557 MB)? Pick it directly from Downloads.',
  },
  {
    id: 'custom-url',
    label: 'Custom Model URL / Hugging Face',
    sizeHint: 'Optional token',
    note: 'Load any compatible .litertlm URL or hf:// repo. Gated models need a read-only HF token (kept in memory only).',
  },
];

export interface WebEdgeSnapshot {
  status: WebEdgeStatus;
  loadedLabel: string;
  loadedBytes: number;
  totalBytes: number | null;
  progressPct: number | null;
  speedBps: number | null;
  etaSec: number | null;
  message: string;
  error: string | null;
  webGpuSupported: boolean | null;
  webGpuDetail: string | null;
  busyGenerating: boolean;
  savedModels: SavedModelRecord[];
  storageInfo: StorageEstimateInfo;
  loadedFromCache: boolean;
}

interface LiteRtContentPart {
  type?: string;
  text?: string;
}

interface LiteRtStreamChunk {
  content?: string | LiteRtContentPart[];
  finish_reason?: string;
}

interface LiteRtConversation {
  sendMessageStream(input: string): AsyncIterable<LiteRtStreamChunk>;
  cancel(): void;
  close(): Promise<void>;
}

interface LiteRtEngine {
  createConversation(config?: {
    systemMessage?: string;
    thinkingConfig?: { enableThinking?: boolean; thinkingTokenBudget?: number };
  }): Promise<LiteRtConversation>;
  close(): Promise<void>;
}

interface LiteRtModule {
  Engine: {
    create(config: {
      model: string | File | { url: string; accessToken?: string };
      maxNumTokens?: number;
      onModelLoadProgress?: (progress: {
        source?: string;
        loadedBytes?: number;
        totalBytes?: number;
      }) => void;
      signal?: AbortSignal;
    }): Promise<LiteRtEngine>;
  };
}

let snapshot: WebEdgeSnapshot = {
  status: 'idle',
  loadedLabel: '',
  loadedBytes: 0,
  totalBytes: null,
  progressPct: null,
  speedBps: null,
  etaSec: null,
  message: '',
  error: null,
  webGpuSupported: null,
  webGpuDetail: null,
  busyGenerating: false,
  savedModels: listSavedModelRecords(),
  storageInfo: {
    supported: isOpfsSupported(),
    persisted: false,
    usedBytes: 0,
    quotaBytes: 0,
  },
  loadedFromCache: false,
};

let engineRef: LiteRtEngine | null = null;
let loadAbortController: AbortController | null = null;
let activeConversation: LiteRtConversation | null = null;
const listeners = new Set<() => void>();

function emit(patch: Partial<WebEdgeSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((fn) => fn());
}

export function getWebEdgeSnapshot(): WebEdgeSnapshot {
  return snapshot;
}

export function subscribeWebEdge(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function checkWebGpuSupport(): Promise<{ ok: boolean; detail: string }> {
  if (typeof navigator === 'undefined') {
    const res = { ok: false, detail: 'Browser WebGPU check unavailable.' };
    emit({ webGpuSupported: false, webGpuDetail: res.detail });
    return res;
  }
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter: () => Promise<{ info?: { architecture?: string; description?: string } } | null> };
  };
  if (!nav.gpu) {
    const detail =
      'WebGPU is not available in this browser. Update Chrome (Android 12+) or switch to Local Coach.';
    emit({ webGpuSupported: false, webGpuDetail: detail });
    return { ok: false, detail };
  }
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) {
      const detail =
        'Your browser exposes WebGPU, but no compatible GPU adapter was found. Use Local Coach or a desktop browser.';
      emit({ webGpuSupported: false, webGpuDetail: detail });
      return { ok: false, detail };
    }
    const label = adapter.info?.description || adapter.info?.architecture || 'WebGPU GPU';
    const detail = `WebGPU ready (${label})`;
    emit({ webGpuSupported: true, webGpuDetail: detail });
    return { ok: true, detail };
  } catch {
    const detail = 'Could not initialize WebGPU adapter. Try Chrome or Edge on this tablet.';
    emit({ webGpuSupported: false, webGpuDetail: detail });
    return { ok: false, detail };
  }
}

export function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export function getModelCacheKey(source: string | File, fallbackLabel?: string): string {
  if (typeof source === 'object') {
    return `file:${source.name}`;
  }
  const trimmed = source.trim();
  const preset = WEB_EDGE_PRESETS.find((p) => p.url && p.url === trimmed);
  if (preset) return preset.id;
  const tail = trimmed.split('/').pop()?.split('?')[0] || fallbackLabel || 'custom-model';
  return `url:${tail}`;
}

export async function refreshSavedWebEdgeModels(): Promise<void> {
  const [savedModels, storageInfo] = await Promise.all([
    syncSavedModels(),
    getStorageEstimate(),
  ]);
  emit({ savedModels, storageInfo });
}

export async function deleteCachedWebEdgeModel(key: string): Promise<void> {
  await deleteSavedModel(key);
  await refreshSavedWebEdgeModels();
}

export async function exportCachedWebEdgeModel(key: string): Promise<boolean> {
  return exportSavedModelToDownloads(key);
}

export async function loadWebEdgeModel(params: {
  source: string | File;
  label: string;
  cacheKey?: string;
  accessToken?: string;
  saveLocalCopy?: boolean;
}): Promise<boolean> {
  const { source, label, accessToken, saveLocalCopy = false } = params;
  const resolvedKey = params.cacheKey || getModelCacheKey(source, label);

  if (snapshot.status === 'downloading' || snapshot.status === 'initializing') {
    return false;
  }

  emit({
    status: 'checking',
    error: null,
    message: 'Checking browser graphics support…',
    loadedBytes: 0,
    totalBytes: null,
    progressPct: null,
    speedBps: null,
    etaSec: null,
    loadedFromCache: false,
  });

  if (isStrictOfflineEnabled()) {
    const msg =
      'Strict Offline Shield is enabled. Turn it off in Privacy settings to load the WebGPU runtime from jsDelivr or download model files. Local Coach still works 100% offline.';
    emit({ status: 'error', error: msg, message: '' });
    return false;
  }

  const gpu = await checkWebGpuSupport();
  if (!gpu.ok) {
    emit({ status: 'error', error: gpu.detail, message: '' });
    return false;
  }

  // Release any previously loaded model first to protect 8 GB tablet RAM
  await unloadWebEdgeModel();

  const controller = new AbortController();
  loadAbortController = controller;
  const startedAt = Date.now();
  const calcRate = (loadedBytes: number, totalBytes: number | null) => {
    const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
    const speedBps = loadedBytes > 0 ? loadedBytes / elapsedSec : null;
    const etaSec =
      speedBps && totalBytes && totalBytes > loadedBytes
        ? Math.round((totalBytes - loadedBytes) / speedBps)
        : null;
    return { speedBps, etaSec };
  };

  emit({
    status: 'downloading',
    loadedLabel: label,
    message: 'Checking saved local model files…',
    error: null,
    loadedBytes: 0,
    totalBytes: typeof source === 'object' ? source.size : null,
    progressPct: 0,
  });

  try {
    let modelFile: File | null = null;
    let fromCache = false;

    // 1. Check persistent local browser file storage (OPFS) first when loading by URL/key
    if (typeof source === 'string' && isOpfsSupported()) {
      const cached = await getSavedModelFile(resolvedKey);
      if (cached) {
        modelFile = cached.file;
        fromCache = true;
        emit({
          status: 'initializing',
          loadedBytes: cached.file.size,
          totalBytes: cached.file.size,
          progressPct: 100,
          loadedFromCache: true,
          message: `Found ${label} in local storage (${formatBytesMb(cached.file.size)}) — loading offline…`,
        });
      }
    }

    // 2. If user picked a File and asked to keep a copy in browser storage, persist it once
    if (!modelFile && typeof source === 'object') {
      if (saveLocalCopy && isOpfsSupported()) {
        emit({
          status: 'downloading',
          message: `Saving ${label} to browser storage for instant reuse…`,
          totalBytes: source.size,
        });
        const saved = await saveFileToLocalCache({
          key: resolvedKey,
          label,
          file: source,
          signal: controller.signal,
          onProgress: (loadedBytes, totalBytes) => {
            const pct = totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : null;
            const { speedBps, etaSec } = calcRate(loadedBytes, totalBytes);
            emit({
              status: 'downloading',
              loadedBytes,
              totalBytes,
              progressPct: pct,
              speedBps,
              etaSec,
              message: `Saving locally: ${formatBytesMb(loadedBytes)} / ${formatBytesMb(totalBytes)}`,
            });
          },
        });
        modelFile = saved.file;
        fromCache = true;
        void refreshSavedWebEdgeModels();
      } else {
        modelFile = source;
      }
    }

    // 3. Remote HTTP(S) URL not cached yet: stream directly to OPFS disk storage so it downloads only ONCE
    let modelInput: string | File | { url: string; accessToken?: string } | null = modelFile;
    if (!modelInput && typeof source === 'string') {
      const isHttpUrl = /^https?:\/\//i.test(source.trim());
      if (isHttpUrl && isStrictOfflineEnabled()) {
        throw new Error('Strict Offline Shield is enabled. Turn it off in Privacy settings to download a model file.');
      }
      if (isHttpUrl && isOpfsSupported()) {
        try {
          emit({
            status: 'downloading',
            message: `Downloading ${label} into local browser storage (one-time)…`,
          });
          const saved = await downloadUrlToLocalCache({
            key: resolvedKey,
            label,
            url: source.trim(),
            accessToken,
            signal: controller.signal,
            onProgress: (loadedBytes, totalBytes) => {
              const pct =
                totalBytes && totalBytes > 0
                  ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
                  : null;
              const { speedBps, etaSec } = calcRate(loadedBytes, totalBytes);
              emit({
                status: 'downloading',
                loadedBytes,
                totalBytes,
                progressPct: pct,
                speedBps,
                etaSec,
                message: `Downloading & saving locally: ${formatBytesMb(loadedBytes)}${
                  totalBytes ? ` / ${formatBytesMb(totalBytes)}` : ''
                }`,
              });
            },
          });
          modelInput = saved.file;
          fromCache = true;
          void refreshSavedWebEdgeModels();
        } catch (dlErr) {
          if (
            (dlErr instanceof DOMException && dlErr.name === 'AbortError') ||
            controller.signal.aborted
          ) {
            throw dlErr;
          }
          const msg = dlErr instanceof Error ? dlErr.message : '';
          if (/401|403|unauthorized|Strict Offline Shield/i.test(msg) || isStrictOfflineEnabled()) {
            throw dlErr;
          }
          emit({
            status: 'downloading',
            message: `Local file cache unavailable (${msg || 'storage/CORS limit'}) — loading directly…`,
          });
          modelInput = accessToken?.trim()
            ? { url: source.trim(), accessToken: accessToken.trim() }
            : source.trim();
        }
      } else {
        if (/^saved:\/\//i.test(source.trim())) {
          void refreshSavedWebEdgeModels();
          throw new Error(
            'This saved model file is no longer in browser storage. Please choose the file again or re-download it.'
          );
        }
        modelInput = accessToken?.trim()
          ? { url: source.trim(), accessToken: accessToken.trim() }
          : source.trim();
      }
    }

    if (controller.signal.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    if (isStrictOfflineEnabled()) {
      throw new Error(
        'Strict Offline Shield is enabled. Turn it off in Privacy settings to load the WebGPU runtime from jsDelivr.'
      );
    }

    emit({
      status: 'initializing',
      message: 'Starting Google AI Edge WebGPU runtime…',
      loadedFromCache: fromCache,
    });

    const mod = (await import(
      /* @vite-ignore */ LITERT_LM_CDN_URL
    )) as LiteRtModule;

    if (controller.signal.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const engine = await mod.Engine.create({
      model: modelInput!,
      // Conservative KV cache cap keeps memory comfortable on 8 GB RAM Android tablets
      maxNumTokens: 2048,
      signal: controller.signal,
      onModelLoadProgress: ({ loadedBytes = 0, totalBytes }) => {
        const knownTotal = typeof totalBytes === 'number' && totalBytes > 0 ? totalBytes : null;
        const pct = knownTotal ? Math.min(100, Math.round((loadedBytes / knownTotal) * 100)) : null;
        emit({
          status: pct !== null && pct >= 100 ? 'initializing' : 'downloading',
          loadedBytes,
          totalBytes: knownTotal,
          progressPct: pct,
          message: fromCache
            ? `Preparing saved model on GPU…${pct !== null ? ` (${pct}%)` : ''}`
            : `Loading ${formatBytesMb(loadedBytes)}${knownTotal ? ` / ${formatBytesMb(knownTotal)}` : ''}`,
        });
      },
    });

    if (controller.signal.aborted) {
      await engine.close().catch(() => undefined);
      throw new DOMException('Cancelled', 'AbortError');
    }

    engineRef = engine;
    emit({
      status: 'ready',
      loadedLabel: label,
      progressPct: 100,
      speedBps: null,
      etaSec: null,
      loadedFromCache: fromCache,
      message: fromCache
        ? `${label} loaded from local storage (zero re-download) and ready offline.`
        : `${label} is loaded on this device and ready to chat offline.`,
      error: null,
    });
    return true;
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === 'AbortError') ||
      controller.signal.aborted
    ) {
      emit({
        status: 'idle',
        loadedLabel: '',
        loadedBytes: 0,
        totalBytes: null,
        progressPct: null,
        speedBps: null,
        etaSec: null,
        message: 'Download cancelled.',
        error: null,
      });
      return false;
    }

    const raw = err instanceof Error ? err.message : 'Failed to load on-device model.';
    let friendly = raw;
    if (/401|403|gated|unauthorized/i.test(raw)) {
      friendly =
        'This Hugging Face model requires accepting its license and entering a read-only HF token (or pick the public Gemma 4 E2B Web option).';
    } else if (/out of memory|oom|allocation|buffer/i.test(raw)) {
      friendly =
        'Your tablet ran low on browser memory. Close other Chrome tabs and try a smaller local .litertlm file (such as Gemma 3 270M or 1B), or switch to Local Coach.';
    }
    emit({
      status: 'error',
      loadedLabel: '',
      progressPct: null,
      speedBps: null,
      etaSec: null,
      message: '',
      error: friendly,
    });
    return false;
  } finally {
    if (loadAbortController === controller) loadAbortController = null;
  }
}

export function cancelWebEdgeLoad(): void {
  loadAbortController?.abort();
}

export async function unloadWebEdgeModel(): Promise<void> {
  if (activeConversation) {
    try {
      activeConversation.cancel();
      await activeConversation.close();
    } catch {
      // Ignore cleanup errors
    }
    activeConversation = null;
  }
  if (engineRef) {
    try {
      await engineRef.close();
    } catch {
      // Ignore cleanup errors
    }
    engineRef = null;
  }
  if (snapshot.status === 'ready' || snapshot.status === 'initializing') {
    emit({
      status: 'idle',
      loadedLabel: '',
      loadedBytes: 0,
      totalBytes: null,
      progressPct: null,
      message: 'Model unloaded and tablet memory freed.',
      error: null,
      busyGenerating: false,
    });
  }
}

function extractChunkText(chunk: LiteRtStreamChunk): string {
  if (typeof chunk.content === 'string') return chunk.content;
  if (Array.isArray(chunk.content)) {
    return chunk.content
      .map((p) => (p?.type === 'text' || typeof p?.text === 'string' ? p.text || '' : ''))
      .join('');
  }
  return '';
}

export async function streamWebEdgeChat(params: {
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  prompt: string;
  onDelta?: (fullText: string) => void;
  signal?: AbortSignal;
}): Promise<{ reply: string; modelUsed: string }> {
  if (!engineRef || snapshot.status !== 'ready') {
    throw new Error(
      'No on-device tablet model is loaded yet. Open Local AI → Tablet Browser AI to load Gemma 4 E2B Web (or a local .litertlm file).'
    );
  }

  emit({ busyGenerating: true });
  let conv: LiteRtConversation | null = null;
  let full = '';

  const onAbort = () => {
    try {
      conv?.cancel();
    } catch {
      // Ignore
    }
  };
  params.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    // Use a fresh conversation with compact recent history so cancelled turns never lock future messages
    conv = await engineRef.createConversation({
      systemMessage: params.systemPrompt,
      thinkingConfig: { enableThinking: false },
    });
    activeConversation = conv;

    const historyText = params.history
      .slice(-4)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 400)}`)
      .join('\n');

    const inputText = historyText
      ? `Recent conversation:\n${historyText}\n\nUser: ${params.prompt}`
      : params.prompt;

    for await (const chunk of conv.sendMessageStream(inputText)) {
      if (params.signal?.aborted) break;
      const delta = extractChunkText(chunk);
      if (delta) {
        full += delta;
        params.onDelta?.(full);
      }
    }

    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const cleaned = full.trim();
    if (!cleaned) {
      throw new Error('The on-device model returned an empty reply. Try a shorter prompt.');
    }

    return {
      reply: cleaned,
      modelUsed: snapshot.loadedLabel || 'Gemma WebGPU',
    };
  } finally {
    params.signal?.removeEventListener('abort', onAbort);
    if (conv) {
      try {
        await conv.close();
      } catch {
        // Ignore
      }
    }
    if (activeConversation === conv) activeConversation = null;
    emit({ busyGenerating: false });
  }
}
