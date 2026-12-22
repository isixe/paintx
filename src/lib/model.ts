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

async function openModelCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(MODEL_CACHE_NAME);
  } catch {
    return null;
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
  const cache = await openModelCache();
  if (!cache) return null;
  const key = new URL(modelCacheKey(model), location.origin).href;
  const response = await cache.match(key);
  if (!response) return null;
  const buffer = await response.arrayBuffer();
  return buffer.byteLength > 1_000_000 ? buffer : null;
}

export async function cacheModel(buffer: ArrayBuffer, model: ModelDescriptor): Promise<boolean> {
  const cache = await openModelCache();
  if (!cache) return false;
  const key = new URL(modelCacheKey(model), location.origin).href;
  try {
    await cache.put(
      key,
      new Response(buffer.slice(0), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(buffer.byteLength),
        },
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export interface CachedModelInfo {
  bytes: number;
}

export async function inspectCachedModel(model: ModelDescriptor): Promise<CachedModelInfo | null> {
  const cache = await openModelCache();
  if (!cache) return null;
  const key = new URL(modelCacheKey(model), location.origin).href;
  const response = await cache.match(key);
  if (!response) return null;
  const reported = Number(response.headers.get('content-length') || 0);
  if (reported > 1_000_000) return { bytes: reported };
  const blob = await response.blob();
  return blob.size > 1_000_000 ? { bytes: blob.size } : null;
}

export async function clearCachedModel(model: ModelDescriptor): Promise<void> {
  const cache = await openModelCache();
  if (!cache) return;
  await cache.delete(new URL(modelCacheKey(model), location.origin).href);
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
