import { ref } from 'vue';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'moonshine.theme';
const LIGHT_THEME_COLOR = '#f8fafc';
const DARK_THEME_COLOR = '#0f1217';

function readTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch (error) {
    console.warn('无法读取主题设置', error);
    return 'light';
  }
}

export const theme = ref<Theme>('light');

export function applyTheme(next: Theme) {
  theme.value = next;
  const root = document.documentElement;
  root.classList.toggle('dark', next === 'dark');
  root.style.colorScheme = next;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = next === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch (error) {
    console.warn('无法保存主题设置', error);
  }
}

export function initTheme() {
  applyTheme(readTheme());
}

export function toggleTheme() {
  applyTheme(theme.value === 'dark' ? 'light' : 'dark');
}
