import { useSyncExternalStore } from 'react'

export type Look = 'light' | 'alt' | 'dark' | 'blue'
export type Theme = 'system' | Look
/** Stehen in der Leiste und in den Einstellungen. */
export const LOOKS: [Exclude<Look, 'blue'>, string][] = [['light', 'Hell'], ['alt', 'Alternativ'], ['dark', 'Dunkel']]
/** Alle wählbaren Designs; die zusätzlichen gibt es nur in den Einstellungen. */
export const ALL_LOOKS: [Look, string][] = [...LOOKS, ['blue', 'Schieferblau']]
const KEY = 'stockwatch.theme'
const system = matchMedia('(prefers-color-scheme: dark)'), listeners = new Set<() => void>()
// Version 5.1 hieß das dritte Design „mid“
const read = (): Theme => { try { const t = localStorage.getItem(KEY)?.replace('mid', 'alt'); return ALL_LOOKS.some(([k]) => k === t) ? (t as Look) : 'system' } catch { return 'system' } }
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
