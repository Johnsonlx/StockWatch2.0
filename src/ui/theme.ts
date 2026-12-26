export type Theme = 'system' | 'light' | 'dark'
const KEY = 'stockwatch.theme'
export function getTheme(): Theme { try { return (localStorage.getItem(KEY) as Theme) || 'system' } catch { return 'system' } }
export function applyTheme(t: Theme = getTheme()) {
  try { localStorage.setItem(KEY, t) } catch { /* Speicher gesperrt: gilt nur für diese Sitzung */ }
  if (t === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = t
}
