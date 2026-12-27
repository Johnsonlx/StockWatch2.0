import { useSyncExternalStore } from 'react'

export type Theme = 'system' | 'light' | 'dark'
const KEY = 'stockwatch.theme', SURFACE = { light: '#f5f6f1', dark: '#080f26' }
const system = matchMedia('(prefers-color-scheme: dark)'), listeners = new Set<() => void>()
const read = (): Theme => { try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'system' } catch { return 'system' } }
let chosen = read()

function show() {
  const dark = chosen === 'dark' || (chosen === 'system' && system.matches), root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? SURFACE.dark : SURFACE.light)
  listeners.forEach(f => f())
}
/** Setzt das gespeicherte Design und folgt dem Betriebssystem, solange „Wie das Gerät“ gilt. */
export function startTheme() {
  system.addEventListener('change', () => { if (chosen === 'system') show() })
  // In der eingebetteten Demo gibt die umgebende Seite das Design vor, bis jemand selbst umschaltet.
  if (!(import.meta.env.VITE_DEMO === '1' && document.documentElement.dataset.theme)) show()
}
export function setTheme(t: Theme) {
  chosen = t
  try { localStorage.setItem(KEY, t) } catch { /* Speicher gesperrt: gilt nur für diese Sitzung */ }
  // Weiches Überblenden der ganzen Seite in einem Schritt statt vieler einzelner Farbübergänge
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(show)
  else show()
}
const sub = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const useTheme = () => useSyncExternalStore(sub, () => chosen)
export const useDark = () => useSyncExternalStore(sub, () => document.documentElement.dataset.theme === 'dark')
