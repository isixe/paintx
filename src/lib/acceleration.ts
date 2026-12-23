import { ref } from 'vue';
import { t } from './i18n';

/**
 * GPU acceleration preference, shared by the editor side panel and the
 * settings page. Persisted in localStorage; defaults to enabled so inference
 * prefers WebGPU and falls back to multithreaded CPU when it is unavailable.
 */
const STORAGE_KEY = 'paintx.gpu';

function readPreference(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch (error) {
    console.warn(t('warnReadGpuPreference'), error);
  }
  return true;
}

/** `true` means prefer WebGPU with automatic CPU fallback. */
export const gpuAcceleration = ref(true);

let initialized = false;

/** Apply the persisted preference once per page load. */
export function initGpuAcceleration(): void {
  if (initialized) return;
  initialized = true;
  gpuAcceleration.value = readPreference();
}

/** Persist a manual user choice and keep the shared ref in sync. */
export function setGpuAcceleration(enabled: boolean): void {
  gpuAcceleration.value = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch (error) {
    console.warn(t('warnSaveGpuPreference'), error);
  }
}
