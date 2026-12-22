import {
  MODEL_CACHE_NAME,
  MODEL_ID_STORAGE_KEY,
  FAVORITE_MODEL_IDS_STORAGE_KEY,
  MODELS,
  DEFAULT_MODEL_ID,
  localModelUrl,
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

export function readFavoriteModelIds(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(FAVORITE_MODEL_IDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(MODELS.map((model) => model.id));
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && validIds.has(id)))];
  } catch (error) {
    console.warn(t('warnReadFavorites'), error);
    return [];
  }
}

export function persistFavoriteModelIds(ids: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FAVORITE_MODEL_IDS_STORAGE_KEY, JSON.stringify([...new Set(ids)]));
  } catch (error) {
    console.warn(t('warnSaveFavorites'), error);
  }
}

export async function readCachedModel(model: ModelDescriptor): Promise<ArrayBuffer | null> {
  return (await loadStoredModel(model))?.buffer ?? null;
}

export async function cacheModel(buffer: ArrayBuffer, model: ModelDescriptor): Promise<boolean> {
  return idbPutModel(model, buffer.slice(0));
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

async function probeLocalModel(model: ModelDescriptor): Promise<boolean> {
  try {
    const response = await fetch(localModelUrl(model), { method: 'HEAD' });
    if (!response.ok) return false;
    const length = Number(response.headers.get('content-length') || 0);
    return length > 1_000_000;
  } catch {
    return false;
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

  if (await probeLocalModel(model)) {
    const buffer = await fetchWithProgress(localModelUrl(model), onProgress, signal);
    const cached = await cacheModel(buffer, model);
    return { buffer, source: t('sourceLocalModel'), cached };
  }

  let lastError: unknown = new Error(t('errModelDownload'));
  for (const source of model.sources) {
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
  return readSelectedModelId() ?? DEFAULT_MODEL_ID;
}

export const ALL_MODELS = MODELS;
