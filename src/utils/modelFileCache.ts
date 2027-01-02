import { isStrictOfflineEnabled } from './privacyCrypto';

export interface SavedModelRecord {
  key: string;
  label: string;
  fileName: string;
  sourceUrl?: string;
  bytes: number;
  savedAt: string;
}

export interface StorageEstimateInfo {
  supported: boolean;
  persisted: boolean;
  usedBytes: number;
  quotaBytes: number;
}

const META_STORAGE_KEY = 'pr_web_edge_saved_models_v1';
const OPFS_DIR_NAME = 'pr-litert-models';
export const MAX_MODEL_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_SAVED_MODEL_RECORDS = 20;
const MAX_META_TEXT_CHARS = 200;

interface OpfsFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort?(reason?: unknown): Promise<void>;
  }>;
}

interface OpfsDirHandle {
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<OpfsDirHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<OpfsFileHandle>;
  removeEntry(name: string): Promise<void>;
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = cleaned || 'model';
  return base.endsWith('.litertlm') ? base : `${base}.litertlm`;
}

export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof (navigator.storage as { getDirectory?: () => Promise<OpfsDirHandle> } | undefined)
      ?.getDirectory === 'function'
  );
}

async function getModelsDir(create = true): Promise<OpfsDirHandle> {
  const storage = navigator.storage as unknown as {
    getDirectory: () => Promise<OpfsDirHandle>;
  };
  const root = await storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR_NAME, { create });
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageEstimate(): Promise<StorageEstimateInfo> {
  const supported = isOpfsSupported();
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { supported, persisted: false, usedBytes: 0, quotaBytes: 0 };
  }
  try {
    const est = await navigator.storage.estimate();
    const persisted = (await navigator.storage.persisted?.()) ?? false;
    return {
      supported,
      persisted,
      usedBytes: est.usage ?? 0,
      quotaBytes: est.quota ?? 0,
    };
  } catch {
    return { supported, persisted: false, usedBytes: 0, quotaBytes: 0 };
  }
}

/**
 * Source URLs are persisted in plaintext localStorage metadata, so never keep
 * credentials, signed query strings, or fragments. The download itself may use
 * the original signed URL once; only origin + path is remembered.
 */
export function sanitizeSavedModelSourceUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048) return undefined;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return undefined;
  }
}

export function sanitizeSavedModelRecords(value: unknown): SavedModelRecord[] {
  if (!Array.isArray(value)) return [];
  const seenKeys = new Set<string>();
  const seenFiles = new Set<string>();
  const records: SavedModelRecord[] = [];
  for (const item of value) {
    if (records.length >= MAX_SAVED_MODEL_RECORDS) break;
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<SavedModelRecord>;
    const key = typeof raw.key === 'string' ? raw.key.trim().slice(0, MAX_META_TEXT_CHARS) : '';
    const fileName = typeof raw.fileName === 'string' ? raw.fileName.trim().toLowerCase() : '';
    if (
      !key ||
      seenKeys.has(key) ||
      seenFiles.has(fileName) ||
      !/^[a-z0-9][a-z0-9._-]*\.litertlm$/.test(fileName) ||
      fileName.includes('..') ||
      typeof raw.bytes !== 'number' ||
      !Number.isFinite(raw.bytes) ||
      raw.bytes < 0 ||
      raw.bytes > MAX_MODEL_BYTES
    ) {
      continue;
    }
    seenKeys.add(key);
    seenFiles.add(fileName);
    records.push({
      key,
      label:
        typeof raw.label === 'string' && raw.label.trim()
          ? raw.label.trim().slice(0, MAX_META_TEXT_CHARS)
          : key,
      fileName,
      sourceUrl: sanitizeSavedModelSourceUrl(raw.sourceUrl),
      bytes: Math.floor(raw.bytes),
      savedAt:
        typeof raw.savedAt === 'string' && raw.savedAt.trim()
          ? raw.savedAt.trim().slice(0, 40)
          : new Date(0).toISOString(),
    });
  }
  return records;
}

function readMetaMap(): SavedModelRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSavedModelRecords(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeMetaMap(list: SavedModelRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      META_STORAGE_KEY,
      JSON.stringify(sanitizeSavedModelRecords(list))
    );
  } catch {
    // Ignore tiny metadata quota errors
  }
}

export function listSavedModelRecords(): SavedModelRecord[] {
  return readMetaMap();
}

/**
 * Verifies metadata against actual OPFS files and drops entries cleared by the browser.
 */
export async function syncSavedModels(): Promise<SavedModelRecord[]> {
  const records = readMetaMap();
  if (!isOpfsSupported() || records.length === 0) return records;

  try {
    const dir = await getModelsDir(false);
    const verified: SavedModelRecord[] = [];
    for (const rec of records) {
      try {
        const handle = await dir.getFileHandle(rec.fileName, { create: false });
        const file = await handle.getFile();
        if (file.size > 0) {
          verified.push({ ...rec, bytes: file.size });
        }
      } catch {
        // File removed externally
      }
    }
    if (verified.length !== records.length) {
      writeMetaMap(verified);
    }
    return verified;
  } catch {
    if (records.length > 0) writeMetaMap([]);
    return [];
  }
}

export async function getSavedModelFile(key: string): Promise<{
  record: SavedModelRecord;
  file: File;
} | null> {
  if (!isOpfsSupported()) return null;
  const record = readMetaMap().find((r) => r.key === key);
  if (!record) return null;

  try {
    const dir = await getModelsDir(false);
    const handle = await dir.getFileHandle(record.fileName, { create: false });
    const file = await handle.getFile();
    if (file.size <= 0) return null;
    return { record: { ...record, bytes: file.size }, file };
  } catch {
    writeMetaMap(readMetaMap().filter((r) => r.key !== key));
    return null;
  }
}

function upsertRecord(rec: SavedModelRecord): void {
  const next = readMetaMap().filter((r) => r.key !== rec.key);
  next.unshift(rec);
  writeMetaMap(next);
}

/**
 * Streams a remote HTTPS .litertlm file directly to Origin Private File System (OPFS)
 * so multi-GB models never exhaust tablet RAM and never need to be re-downloaded.
 */
export async function downloadUrlToLocalCache(params: {
  key: string;
  label: string;
  url: string;
  accessToken?: string;
  signal?: AbortSignal;
  onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
}): Promise<{ file: File; record: SavedModelRecord }> {
  const { key, label, url, accessToken, signal, onProgress } = params;
  if (isStrictOfflineEnabled()) {
    throw new Error('Strict Offline Shield is enabled. Turn it off in Privacy settings to download a model file.');
  }
  if (!isOpfsSupported()) {
    throw new Error('This browser does not support persistent local file storage (OPFS).');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('Enter a valid HTTPS download URL.');
  }
  if (parsedUrl.username || parsedUrl.password) {
    throw new Error('Remove the username/password from the model URL before downloading.');
  }
  const isLoopback =
    parsedUrl.hostname === 'localhost' ||
    parsedUrl.hostname === '127.0.0.1' ||
    parsedUrl.hostname === '[::1]';
  if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && isLoopback)) {
    throw new Error(
      'Model downloads require HTTPS (plain HTTP is only allowed from localhost).'
    );
  }
  if (accessToken?.trim()) {
    const host = parsedUrl.hostname.toLowerCase();
    const isHuggingFace = host === 'huggingface.co' || host.endsWith('.hf.co');
    if (!isHuggingFace) {
      throw new Error(
        'For your safety, a Hugging Face token is only sent to huggingface.co / *.hf.co URLs.'
      );
    }
  }

  await requestPersistentStorage();

  const headers: Record<string, string> = {};
  if (accessToken?.trim()) {
    headers.Authorization = `Bearer ${accessToken.trim()}`;
  }

  const resp = await fetch(parsedUrl.toString(), { headers, signal });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error('401 Unauthorized: This model requires a read-only Hugging Face token.');
    }
    throw new Error(`Download failed (HTTP ${resp.status}).`);
  }

  const contentLengthHeader = resp.headers.get('content-length');
  const parsedTotal = contentLengthHeader ? Number(contentLengthHeader) : NaN;
  const totalBytes = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;
  if (totalBytes !== null && totalBytes > MAX_MODEL_BYTES) {
    throw new Error('Model file is larger than the 4 GB safety limit.');
  }

  const fileName = sanitizeFileName(key);
  const dir = await getModelsDir(true);
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();

  let loadedBytes = 0;
  try {
    if (resp.body) {
      const reader = resp.body.getReader();
      let lastEmit = 0;
      while (true) {
        if (signal?.aborted) {
          throw new DOMException('Cancelled', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          loadedBytes += value.byteLength;
          if (loadedBytes > MAX_MODEL_BYTES) {
            throw new Error('Model file exceeded the 4 GB safety limit.');
          }
          await writable.write(value);
          const now = Date.now();
          if (now - lastEmit > 120 || (totalBytes && loadedBytes >= totalBytes)) {
            lastEmit = now;
            onProgress?.(loadedBytes, totalBytes);
          }
        }
      }
    } else {
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.byteLength > MAX_MODEL_BYTES) {
        throw new Error('Model file exceeded the 4 GB safety limit.');
      }
      await writable.write(buf);
      loadedBytes = buf.byteLength;
      onProgress?.(loadedBytes, totalBytes ?? loadedBytes);
    }

    await writable.close();
  } catch (err) {
    try {
      if (writable.abort) {
        await writable.abort(err);
      } else {
        await writable.close();
      }
    } catch {
      // Ignore abort errors
    }
    try {
      await dir.removeEntry(fileName);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }

  const file = await handle.getFile();
  if (file.size <= 0 || loadedBytes <= 0) {
    try {
      await dir.removeEntry(fileName);
    } catch {
      // Ignore cleanup errors
    }
    throw new Error('Downloaded model file was empty, so it was not saved.');
  }
  const record: SavedModelRecord = {
    key,
    label,
    fileName,
    sourceUrl: sanitizeSavedModelSourceUrl(url),
    bytes: file.size || loadedBytes,
    savedAt: new Date().toISOString(),
  };
  upsertRecord(record);
  return { file, record };
}

/**
 * Streams a user-picked .litertlm File into persistent browser storage (OPFS)
 * so the user doesn't have to re-pick it on future visits.
 */
export async function saveFileToLocalCache(params: {
  key: string;
  label: string;
  file: File;
  signal?: AbortSignal;
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
}): Promise<{ file: File; record: SavedModelRecord }> {
  const { key, label, file: inputFile, signal, onProgress } = params;
  if (!Number.isFinite(inputFile.size) || inputFile.size <= 0) {
    throw new Error('That model file is empty, so it was not saved.');
  }
  if (inputFile.size > MAX_MODEL_BYTES) {
    throw new Error('Model file is larger than the 4 GB safety limit.');
  }
  if (!isOpfsSupported()) {
    throw new Error('This browser does not support persistent local file storage (OPFS).');
  }

  await requestPersistentStorage();

  const fileName = sanitizeFileName(key);
  const dir = await getModelsDir(true);
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();

  let copied = 0;
  const total = inputFile.size;
  try {
    const reader = inputFile.stream().getReader();
    let lastEmit = 0;
    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        copied += value.byteLength;
        if (copied > MAX_MODEL_BYTES) {
          throw new Error('Model file exceeded the 4 GB safety limit.');
        }
        await writable.write(value);
        const now = Date.now();
        if (now - lastEmit > 120 || copied >= total) {
          lastEmit = now;
          onProgress?.(copied, total);
        }
      }
    }
    await writable.close();
  } catch (err) {
    try {
      if (writable.abort) {
        await writable.abort(err);
      } else {
        await writable.close();
      }
    } catch {
      // Ignore
    }
    try {
      await dir.removeEntry(fileName);
    } catch {
      // Ignore
    }
    throw err;
  }

  const savedFile = await handle.getFile();
  const record: SavedModelRecord = {
    key,
    label,
    fileName,
    bytes: savedFile.size || copied,
    savedAt: new Date().toISOString(),
  };
  upsertRecord(record);
  return { file: savedFile, record };
}

export async function deleteSavedModel(key: string): Promise<void> {
  const existing = readMetaMap();
  const target = existing.find((r) => r.key === key);
  if (target && isOpfsSupported()) {
    try {
      const dir = await getModelsDir(false);
      await dir.removeEntry(target.fileName);
    } catch {
      // Ignore missing file
    }
  }
  writeMetaMap(existing.filter((r) => r.key !== key));
}

export async function exportSavedModelToDownloads(key: string): Promise<boolean> {
  const saved = await getSavedModelFile(key);
  if (!saved) return false;
  const url = URL.createObjectURL(saved.file);
  const a = document.createElement('a');
  a.href = url;
  a.download = saved.record.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
