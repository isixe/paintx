import {
  MODEL_ID_STORAGE_KEY,
  DEFAULT_MODEL_ID_STORAGE_KEY,
  MODELS,
  DEFAULT_MODEL_ID,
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
 * Model buffers persist in IndexedDB: `models` holds the raw ArrayBuffers and
 * `model-meta` holds lightweight metadata so listing cached models never has
 * to deserialize the model payloads.
 */
const MODEL_DB_NAME = 'paintx-model-cache';
const MODEL_STORE = 'models';
const MODEL_META_STORE = 'model-meta';
const MIN_MODEL_BYTES = 1_000_000;

interface StoredModelMeta {
  bytes: number;
  cachedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openModelDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(MODEL_DB_NAME);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(MODEL_STORE);
      db.createObjectStore(MODEL_META_STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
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

async function idbGetModel(model: ModelDescriptor): Promise<ArrayBuffer | null> {
  const db = await openModelDb();
  if (!db) return null;
  try {
    const tx = db.transaction(MODEL_STORE, 'readonly');
    const buffer = await requestToPromise(
      tx.objectStore(MODEL_STORE).get(model.id) as IDBRequest<ArrayBuffer | undefined>,
    );
    await transactionDone(tx);
    return buffer ?? null;
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
    return null;
  }
}

async function idbGetMeta(model: ModelDescriptor): Promise<StoredModelMeta | null> {
  const db = await openModelDb();
  if (!db) return null;
  try {
    const tx = db.transaction(MODEL_META_STORE, 'readonly');
    const meta = await requestToPromise(
      tx.objectStore(MODEL_META_STORE).get(model.id) as IDBRequest<StoredModelMeta | undefined>,
    );
    await transactionDone(tx);
    return meta ?? null;
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
    return null;
  }
}

async function idbDeleteModel(model: ModelDescriptor): Promise<void> {
  const db = await openModelDb();
  if (!db) return;
  try {
    const tx = db.transaction([MODEL_STORE, MODEL_META_STORE], 'readwrite');
    tx.objectStore(MODEL_STORE).delete(model.id);
    tx.objectStore(MODEL_META_STORE).delete(model.id);
    await transactionDone(tx);
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
  }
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
  const buffer = await idbGetModel(model);
  return buffer && buffer.byteLength > MIN_MODEL_BYTES ? buffer : null;
}

export async function cacheModel(buffer: ArrayBuffer, model: ModelDescriptor): Promise<boolean> {
  const db = await openModelDb();
  if (!db) return false;
  try {
    const tx = db.transaction([MODEL_STORE, MODEL_META_STORE], 'readwrite');
    // IndexedDB structured-clones the buffer synchronously during put(), so pass
    // it as-is instead of paying for an extra full-size slice copy.
    tx.objectStore(MODEL_STORE).put(buffer, model.id);
    tx.objectStore(MODEL_META_STORE).put(
      { bytes: buffer.byteLength, cachedAt: Date.now() } satisfies StoredModelMeta,
      model.id,
    );
    await transactionDone(tx);
    return true;
  } catch (error) {
    console.warn(t('warnModelDbAccess'), error);
    return false;
  }
}

export interface CachedModelInfo {
  bytes: number;
}

export async function inspectCachedModel(model: ModelDescriptor): Promise<CachedModelInfo | null> {
  // Never deserialize the multi-megabyte model buffer here: this runs for every
  // model whenever the model state becomes ready, and reading the buffers just
  // to count them froze the main thread long enough to drop canvas strokes.
  const meta = await idbGetMeta(model);
  return meta ? { bytes: meta.bytes } : null;
}

export async function clearCachedModel(model: ModelDescriptor): Promise<void> {
  await idbDeleteModel(model);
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
