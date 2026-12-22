import type { Ref } from 'vue';
import { createI18n } from 'vue-i18n';
import { messages, type Locale, type MessageKey } from '@/locales/messages';

export type { Locale, MessageKey } from '@/locales/messages';

export const LOCALE_STORAGE_KEY = 'paintx.locale';

function readStoredLocale(): Locale | null {
  try {
    const value = localStorage.getItem(LOCALE_STORAGE_KEY);
    return value === 'zh' || value === 'en' ? value : null;
  } catch {
    return null;
  }
}

function detectBrowserLocale(): Locale {
  if (typeof navigator === 'undefined') return 'zh';
  const languages =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  const primary = (languages[0] || 'zh').toLowerCase();
  return primary.startsWith('zh') ? 'zh' : 'en';
}

const initialLocale = readStoredLocale() ?? detectBrowserLocale();

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale,
  fallbackLocale: 'en',
  messages,
  missingWarn: false,
  fallbackWarn: false,
});

export const locale = i18n.global.locale as unknown as Ref<Locale>;

export function getLocale(): Locale {
  return i18n.global.locale.value as Locale;
}

type GlobalTranslator = {
  t: (key: string, params?: Record<string, unknown>) => string;
};

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  return (i18n.global as unknown as GlobalTranslator).t(key, params ?? {});
}

function syncDocumentMeta() {
  if (typeof document === 'undefined') return;
  const current = getLocale();
  document.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
  const path = window.location.pathname.replace(/\/+$/, '');
  const isSettings = path.endsWith('/settings');
  document.title = t(isSettings ? 'metaSettingsTitle' : 'metaTitle');
  const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (meta) meta.content = t(isSettings ? 'metaSettingsDescription' : 'metaDescription');
}

export function initLocale() {
  syncDocumentMeta();
}

export function setLocale(next: Locale) {
  if (next === getLocale()) return;
  i18n.global.locale.value = next;
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, next);
  } catch (error) {
    console.warn('Could not save locale setting', error);
  }
  syncDocumentMeta();
}
