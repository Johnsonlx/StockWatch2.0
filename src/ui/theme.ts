import { useSyncExternalStore } from 'react'

export type Look = 'light' | 'alt' | 'dark'
export type Theme = 'system' | Look
/** Reihenfolge und Namen gelten für Leiste und Einstellungen. */
export const LOOKS: [Look, string][] = [['light', 'Hell'], ['alt', 'Alternativ'], ['dark', 'Dunkel']]
const KEY = 'stockwatch.theme'
const system = matchMedia('(prefers-color-scheme: dark)'), listeners = new Set<() => void>()
// Version 5.1 hieß das dritte Design „mid“
const read = (): Theme => { try { const t = localStorage.getItem(KEY)?.replace('mid', 'alt'); return LOOKS.some(([k]) => k === t) ? (t as Look) : 'system' } catch { return 'system' } }
let chosen = read()

function show() {
  const root = document.documentElement
  root.dataset.theme = chosen === 'system' ? (system.matches ? 'dark' : 'light') : chosen
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim())
  listeners.forEach(f => f())
}
/** Setzt das gespeicherte Design und folgt dem Betriebssystem, solange „Wie das Gerät“ gilt. */
export function startTheme() {
  system.addEventListener('change', () => { if (chosen === 'system') show() })
  // In der eingebetteten Demo gibt die umgebende Seite das Design vor, bis jemand selbst umschaltet.
  if (!(import.meta.env.VITE_DEMO === '1' && document.documentElement.dataset.theme)) show()
}
export function setTheme(t: Theme) {
  if (t === chosen) return
  chosen = t
  try { localStorage.setItem(KEY, t) } catch { /* Speicher gesperrt: gilt nur für diese Sitzung */ }
  // Weiches Überblenden der ganzen Seite in einem Schritt statt vieler einzelner Farbübergänge
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(show)
  else show()
}
const sub = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
/** gewählte Einstellung, auch „system“ */
export const useTheme = () => useSyncExternalStore(sub, () => chosen)
/** tatsächlich gezeigtes Design */
export const useLook = () => useSyncExternalStore(sub, () => (document.documentElement.dataset.theme ?? 'light') as Look)
