export type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';

const KEY = 'theme';
const systemDark = matchMedia('(prefers-color-scheme: dark)');

export const systemTheme = (): Theme => (systemDark.matches ? 'dark' : 'light');

export function getPreference(): ThemePreference {
  const value = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function getTheme(): Theme {
  const preference = getPreference();
  return preference === 'system' ? systemTheme() : preference;
}

/** Applies the preference, remembers it, and fires `themechange` on document. */
export function setPreference(preference: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = preference === 'system' ? 'light dark' : preference;
  try {
    if (preference === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, preference);
  } catch {
    // Storage can be blocked. The choice still applies to this page.
  }
  document.dispatchEvent(new CustomEvent('themechange'));
}

export function onSystemChange(callback: () => void): void {
  systemDark.addEventListener('change', callback);
}
