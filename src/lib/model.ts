import {
  MODEL_CACHE_NAME,
  MODEL_ID_STORAGE_KEY,
  DEFAULT_MODEL_ID_STORAGE_KEY,
  MODELS,
  DEFAULT_MODEL_ID,
  modelCacheKey,
  type ModelDescriptor,
} from './config';
import { t } from './i18n';

export interface ModelLoadResult {
  buffer: ArrayBuffer;
  source: string;
  cached: boolean;
}

type ProgressFn = (loaded: number, total: number) => void;

/**
 * Model buffers persist in IndexedDB: it stores raw ArrayBuffers without
 * wrapping them in synthetic Responses, and survives storage pressure
 * better than the Cache API.
 */
const MODEL_DB_NAME = 'paintx-model-db-v1';
const MODEL_STORE = 'models';
const MIN_MODEL_BYTES = 1_000_000;

interface StoredModel {
  buffer: ArrayBuffer;
  bytes: number;
  cachedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openModelDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(MODEL_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MODEL_STORE)) db.createObjectStore(MODEL_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    console.warn(t('warnOpenModelDb'), error);
    return null;
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

async function idbGetModel(model: ModelDescriptor): Promise<StoredModel | null> {
  const db = await openModelDb();
  if (!db) return null;
  try {
    const tx = db.transaction(MODEL_STORE, 'readonly');
    const stored = await requestToPromise(
      tx.objectStore(MODEL_STORE).get(model.id) as IDBRequest<StoredModel | undefined>,
    );
    await transactionDone(tx);
    return stored ?? null;
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
    return null;
  }
}

async function idbPutStored(model: ModelDescriptor, stored: StoredModel): Promise<boolean> {
  const db = await openModelDb();
  if (!db) return false;
  try {
    const tx = db.transaction(MODEL_STORE, 'readwrite');
    tx.objectStore(MODEL_STORE).put(stored, model.id);
    await transactionDone(tx);
    return true;
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
    return false;
  }
}

async function idbPutModel(model: ModelDescriptor, buffer: ArrayBuffer): Promise<boolean> {
  return idbPutStored(model, { buffer, bytes: buffer.byteLength, cachedAt: Date.now() });
}

async function idbDeleteModel(model: ModelDescriptor): Promise<void> {
  const db = await openModelDb();
  if (!db) return;
  try {
    const tx = db.transaction(MODEL_STORE, 'readwrite');
    tx.objectStore(MODEL_STORE).delete(model.id);
    await transactionDone(tx);
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
  }
}

function legacyCacheEntryUrl(model: ModelDescriptor): string {
  return new URL(modelCacheKey(model), location.origin).href;
}

/** One-time move of a model stored in the legacy Cache API into IndexedDB. */
async function readLegacyCache(model: ModelDescriptor): Promise<StoredModel | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(MODEL_CACHE_NAME);
    const response = await cache.match(legacyCacheEntryUrl(model));
    if (!response) return null;
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength <= MIN_MODEL_BYTES) return null;
    const stored: StoredModel = { buffer, bytes: buffer.byteLength, cachedAt: Date.now() };
    const migrated = await idbPutStored(model, stored);
    if (migrated) await cache.delete(legacyCacheEntryUrl(model));
    return stored;
  } catch {
    return null;
  }
}

async function loadStoredModel(model: ModelDescriptor): Promise<StoredModel | null> {
  const stored = await idbGetModel(model);
  if (stored && stored.bytes > MIN_MODEL_BYTES) return stored;
  return readLegacyCache(model);
}

export function readSelectedModelId(): string | null {
  try {
    return localStorage.getItem(MODEL_ID_STORAGE_KEY);
  } catch (error) {
    console.warn(t('warnReadModelSelection'), error);
    return null;
  }
}

export function persistSelectedModelId(id: string): void {
  try {
    localStorage.setItem(MODEL_ID_STORAGE_KEY, id);
  } catch (error) {
    console.warn(t('warnSaveModelSelection'), error);
  }
}

export function readDefaultModelId(): string {
  try {
    const raw = localStorage.getItem(DEFAULT_MODEL_ID_STORAGE_KEY);
    if (raw && MODELS.some((model) => model.id === raw)) return raw;
    return DEFAULT_MODEL_ID;
  } catch (error) {
    console.warn(t('warnReadDefaultModel'), error);
    return DEFAULT_MODEL_ID;
  }
}

export function persistDefaultModelId(id: string): void {
  try {
    localStorage.setItem(DEFAULT_MODEL_ID_STORAGE_KEY, id);
  } catch (error) {
    console.warn(t('warnSaveDefaultModel'), error);
  }
}

export async function readCachedModel(model: ModelDescriptor): Promise<ArrayBuffer | null> {
  return (await loadStoredModel(model))?.buffer ?? null;
}

export async function cacheModel(buffer: ArrayBuffer, model: ModelDescriptor): Promise<boolean> {
  // IndexedDB structured-clones the buffer synchronously during put(), so pass
  // it as-is instead of paying for an extra full-size slice copy.
  return idbPutModel(model, buffer);
}

export interface CachedModelInfo {
  bytes: number;
}

export async function inspectCachedModel(model: ModelDescriptor): Promise<CachedModelInfo | null> {
  const stored = await loadStoredModel(model);
  return stored ? { bytes: stored.bytes } : null;
}

export async function clearCachedModel(model: ModelDescriptor): Promise<void> {
  await idbDeleteModel(model);
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(MODEL_CACHE_NAME);
    await cache.delete(legacyCacheEntryUrl(model));
  } catch {
    // best effort; the legacy entry is harmless if it cannot be removed
  }
}

/** Bounds how long an unreachable host can delay the reachability probe. */
const PROBE_TIMEOUT_MS = 5_000;

/**
 * HEAD-probe a download source so unreachable hosts (blocked, reset, CORS,
 * timeout) can be skipped before committing to a full download. Never throws.
 */
async function probeSource(url: string, signal?: AbortSignal): Promise<boolean> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return false;
    signal.addEventListener('abort', abort, { once: true });
  }
  const timer = setTimeout(abort, PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
    return response.ok;
  } catch (error) {
    console.warn('Model source probe failed:', url, error);
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function fetchWithProgress(
  url: string,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(
      t('errModelHttp', {
        status: response.status,
        statusText: response.statusText || 'Error',
        url,
      }),
    );
  }
  const total = Number(response.headers.get('content-length') || 0);
  const body = response.body;

  if (!body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength < 1_000_000) {
      throw new Error(t('errModelInvalidFile', { bytes: buffer.byteLength, url }));
    }
    onProgress?.(buffer.byteLength, buffer.byteLength || total);
    return buffer;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      onProgress?.(received, total || received);
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (merged.byteLength < 1_000_000) {
    throw new Error(t('errModelInvalidFile', { bytes: merged.byteLength, url }));
  }
  return merged.buffer;
}

export async function loadModelBuffer(options: {
  model: ModelDescriptor;
  onProgress?: ProgressFn;
  signal?: AbortSignal;
}): Promise<ModelLoadResult> {
  const { model, onProgress, signal } = options;

  const cached = await readCachedModel(model);
  if (cached) {
    onProgress?.(cached.byteLength, cached.byteLength);
    return { buffer: cached, source: t('sourceBrowserCache'), cached: true };
  }

  let lastError: unknown = new Error(t('errModelDownload'));
  const attempts = [
    { label: t('sourcePrimary'), url: model.sources },
    ...model.mirrors.map((url) => ({ label: t('sourceMirror'), url })),
  ];

  // Probe all sources in parallel first: when the primary host is unreachable,
  // skip it and download from the first reachable mirror instead of stalling
  // on a doomed multi-megabyte GET.
  const reachable = await Promise.all(attempts.map((source) => probeSource(source.url, signal)));
  // If every probe fails (e.g. HEAD is blocked by the network), keep the
  // original order instead of discarding all sources.
  const candidates = reachable.some((ok) => ok) ? attempts.filter((_, index) => reachable[index]) : attempts;

  for (const source of candidates) {
    try {
      const buffer = await fetchWithProgress(source.url, onProgress, signal);
      const cached = await cacheModel(buffer, model);
      return { buffer, source: source.label, cached };
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(t('errModelDownload'));
}

export function initialModelId(): string {
  const selectedId = readSelectedModelId();
  if (selectedId && MODELS.some((model) => model.id === selectedId)) return selectedId;
  return readDefaultModelId();
}

export const ALL_MODELS = MODELS;
