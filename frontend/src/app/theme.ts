import { createStore } from './store';

const KEY = 'slook.theme';
export type Theme = 'system' | 'light' | 'dark';

function saved(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export const theme = createStore<Theme>(saved());

export function applyTheme(next: Theme = theme.get()) {
  theme.set(next);
  if (next === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // A preference only.
  }
}

export const isDark = () =>
  theme.get() === 'dark' ||
  (theme.get() === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
