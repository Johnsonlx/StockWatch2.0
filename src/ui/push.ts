/** Push auf diesem Gerät. Auf iPhone und iPad gibt es das nur in der App vom Startbildschirm (ab iOS 16.4). */
import type { Store } from '../data/store'
import { AppError } from '../data/store'

const iosAgent = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const pushState = (): 'ok' | 'install' | 'none' => (iosAgent() && !installed() ? 'install' : 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window ? 'ok' : 'none')
export const isIos = iosAgent

const ready = async () => { const r = await navigator.serviceWorker.getRegistration(); return r ?? null }
export async function current(): Promise<PushSubscription | null> { if (pushState() !== 'ok') return null; return (await ready())?.pushManager.getSubscription() ?? null }
const label = () => { const a = navigator.userAgent, os = iosAgent() ? (/iPad|Macintosh/.test(a) ? 'iPad' : 'iPhone') : /Android/.test(a) ? 'Android' : /Windows/.test(a) ? 'Windows' : /Mac/.test(a) ? 'Mac' : 'Linux'; return `${os}, ${/Firefox/.test(a) ? 'Firefox' : /Edg/.test(a) ? 'Edge' : /Chrome|CriOS/.test(a) ? 'Chrome' : installed() ? 'App' : 'Safari'}` }
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
/** Muss direkt aus einem Fingertipp heraus laufen, sonst fragt das iPhone nicht nach der Erlaubnis. Der Schlüssel ist deshalb schon geladen. */
export async function enable(store: Store, key: string): Promise<void> {
  if (await Notification.requestPermission() !== 'granted') throw new AppError('Mitteilungen sind für StockWatch nicht erlaubt. Bitte in den Einstellungen des Geräts unter Mitteilungen erlauben.')
  const reg = await ready(); if (!reg) throw new AppError('Die App ist noch nicht vollständig geladen. Bitte StockWatch einmal neu öffnen.')
  await navigator.serviceWorker.ready
  const old = await reg.pushManager.getSubscription(), k = old?.options.applicationServerKey, same = !!k && btoa(String.fromCharCode(...new Uint8Array(k))) === btoa(String.fromCharCode(...bytes(key)))
  if (old && !same) await old.unsubscribe()
  const s = old && same ? old : await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), j = s.toJSON()
  await store.savePush({ endpoint: s.endpoint, p256dh: j.keys!.p256dh!, auth: j.keys!.auth!, label: label() })
}
export async function disable(store: Store): Promise<void> {
  const s = await current(); if (!s) return
  await store.deletePush(s.endpoint); await s.unsubscribe()
}
