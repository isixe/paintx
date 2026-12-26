import { ref } from 'vue';
import { t } from './i18n';
import { appVersion } from './version';

const STORAGE_KEY = 'paintx.checkUpdates';

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
}

function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0';
  } catch (error) {
    console.warn(t('warnReadCheckUpdatesPreference'), error);
    return true;
  }
}

/** Whether the desktop app checks GitHub for a new release on startup. */
export const checkUpdatesOnStartup = ref(true);

/** Latest release found by a check, shared so any view can offer the update. */
export const availableUpdate = ref<UpdateInfo | null>(null);

let initialized = false;

/** Apply the persisted preference once per page load. */
export function initCheckUpdatesOnStartup(): void {
  if (initialized) return;
  initialized = true;
  checkUpdatesOnStartup.value = readPreference();
}

/** Persist a manual user choice and keep the shared ref in sync. */
export function setCheckUpdatesOnStartup(enabled: boolean): void {
  checkUpdatesOnStartup.value = enabled;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch (error) {
    console.warn(t('warnSaveCheckUpdatesPreference'), error);
  }
}

/** True only inside the Electron shell, not in a normal browser tab. */
export function isDesktopApp(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron');
}

interface GithubRelease {
  html_url: string;
  tag_name: string;
}

function parseVersion(value: string): number[] {
  return value
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
}

/** Compare dotted numeric versions such as `v0.1.2` and `0.2.0`. */
export function isNewerVersion(latest: string, current: string): boolean {
  const left = parseVersion(latest);
  const right = parseVersion(current);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const next = left[index] ?? 0;
    const present = right[index] ?? 0;
    if (next > present) return true;
    if (next < present) return false;
  }
  return false;
}

/**
 * Ask GitHub whether a newer desktop release is available. Returns `null`
 * when the app is not running in the Electron shell or is already current.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!isDesktopApp()) return null;

  const response = await fetch('https://api.github.com/repos/isixe/paintx/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`GitHub API ${response.status}`);

  const release = (await response.json()) as GithubRelease;
  if (!release?.tag_name || !isNewerVersion(release.tag_name, appVersion)) {
    availableUpdate.value = null;
    return null;
  }

  const info: UpdateInfo = {
    currentVersion: appVersion,
    latestVersion: release.tag_name.replace(/^v/i, ''),
    releaseUrl: release.html_url,
  };
  availableUpdate.value = info;
  return info;
}
