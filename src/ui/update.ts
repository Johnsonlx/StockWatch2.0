/** Service Worker: Start ohne Internet und Hinweis auf eine neue Version. */
import { useSyncExternalStore } from 'react'

let waiting: ServiceWorker | null = null, broken = false
const watchers = new Set<() => void>(), tell = () => watchers.forEach(f => f())
export const useUpdate = () => useSyncExternalStore(f => { watchers.add(f); return () => { watchers.delete(f) } }, () => !!waiting || broken)
export function applyUpdate() {
  if (!waiting) return location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); waiting.postMessage('neu')
}
export function startUpdates() {
  // Eine Datei der alten Version gibt es auf dem Server nicht mehr: Neuladen hilft.
  addEventListener('vite:preloadError', () => { broken = true; tell() })
  if (!import.meta.env.PROD || import.meta.env.VITE_DEMO === '1' || !('serviceWorker' in navigator)) return
  // Erst nach dem Aufbau der Seite, damit der erste Start nicht darauf wartet.
  const later = () => setTimeout(register, 1500)
  if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true })
}
function register() {
  void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    const check = (w: ServiceWorker | null) => { if (w?.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; tell() } }
    check(reg.waiting)
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => check(w)) })
    const look = () => { if (document.visibilityState === 'visible' && navigator.onLine) void reg.update().catch(() => {}) }
    document.addEventListener('visibilitychange', look); setInterval(look, 30 * 60_000)
  }).catch(() => { /* gesperrt, etwa im privaten Modus: dann ohne Offline-Start */ })
}
