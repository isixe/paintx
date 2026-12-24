import { ref } from 'vue';
import { t } from './i18n';

const STORAGE_KEY = 'paintx.batchConcurrency';
export const DEFAULT_BATCH_CONCURRENCY = 3;

/** Logical CPU cores reported by the browser, with a conservative fallback. */
export function cpuCoreCount(): number {
  if (typeof navigator === 'undefined') return 4;
  const cores = navigator.hardwareConcurrency;
  return Number.isFinite(cores) && cores >= 1 ? Math.floor(cores) : 4;
}

/** Reserve one core for layout and UI rendering. */
export function maxBatchConcurrency(): number {
  return Math.max(1, cpuCoreCount() - 1);
}

export function clampBatchConcurrency(value: number): number {
  const max = maxBatchConcurrency();
  const rounded = Number.isFinite(value) ? Math.round(value) : DEFAULT_BATCH_CONCURRENCY;
  return Math.min(max, Math.max(1, rounded));
}

function readPreference(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed)) return clampBatchConcurrency(parsed);
    }
  } catch (error) {
    console.warn(t('warnReadConcurrencyPreference'), error);
  }
  return clampBatchConcurrency(DEFAULT_BATCH_CONCURRENCY);
}

/** Number of images processed in parallel during batch inpainting. */
export const batchConcurrency = ref(clampBatchConcurrency(DEFAULT_BATCH_CONCURRENCY));

let initialized = false;

/** Apply the persisted preference once per page load. */
export function initBatchConcurrency(): void {
  if (initialized) return;
  initialized = true;
  batchConcurrency.value = readPreference();
}

/** Persist a manual user choice and keep the shared ref in sync. */
export function setBatchConcurrency(value: number): void {
  const clamped = clampBatchConcurrency(value);
  batchConcurrency.value = clamped;
  try {
    localStorage.setItem(STORAGE_KEY, String(clamped));
  } catch (error) {
    console.warn(t('warnSaveConcurrencyPreference'), error);
  }
}
