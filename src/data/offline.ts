/**
 * Letzter Stand für den Start ohne Internet. Lesen: Jede erfolgreiche Antwort wird auf dem Gerät abgelegt und nur bei fehlender
 * Verbindung verwendet, mit Datum gekennzeichnet. Schreiben ist ohne Verbindung gesperrt. Beim Abmelden wird alles gelöscht.
 */
import type { Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import type { Quote } from '../core/types'
import { AppError, type Store } from './store'

const NAME = 'stockwatch-offline', TABLE = 'stand', DAY = 86_400_000
interface Entry { key: string; user: string; at: number; value?: unknown }
let opening: Promise<IDBDatabase | null> | null = null
const open = () => (opening ??= new Promise(ok => {
  try { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(TABLE, { keyPath: 'key' }); r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null) } catch { ok(null) } // privater Modus: dann eben ohne
}))
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open(); if (!db) return undefined
  return new Promise(ok => { try { const t = db.transaction(TABLE, mode), r = f(t.objectStore(TABLE)); t.oncomplete = () => ok(r ? r.result : undefined); t.onerror = t.onabort = () => ok(undefined) } catch { ok(undefined) } })
}
let generation = 0 // eine Antwort, die erst nach dem Abmelden eintrifft, darf nichts mehr ablegen
export const clearOffline = async () => { generation++; await run('readwrite', s => s.clear()) }
/** Beim Start: Reste anderer Konten und lange nicht genutzte Einträge entfernen */
const tidy = async (user: string) => { const all = await run<Entry[]>('readonly', s => s.getAll()); const old = (all ?? []).filter(e => e.user !== user || Date.now() - e.at > 60 * DAY); if (old.length) await run('readwrite', s => old.forEach(e => s.delete(e.key))) }

// ---------- Zustand für die Oberfläche ----------
let since: number | null = null // Zeitpunkt des gezeigten Stands, null = verbunden
const watchers = new Set<() => void>(), sub = (f: () => void) => { watchers.add(f); addEventListener('online', f); addEventListener('offline', f); return () => { watchers.delete(f); removeEventListener('online', f); removeEventListener('offline', f) } }
const setSince = (v: number | null) => { if (v !== since) { since = v; watchers.forEach(f => f()) } }
export const isOffline = () => since !== null || !navigator.onLine
/** false = verbunden, sonst Zeitpunkt des Stands (0 = keiner gespeichert) */
export const useOffline = (): number | false => useSyncExternalStore(sub, () => (isOffline() ? since ?? 0 : false))

const network = (e: unknown) => { const x = e as { message?: string; name?: string }; return x?.name === 'FunctionsFetchError' || x?.name === 'AuthRetryableFetchError' || /fetch|network|load failed|timeout/i.test(x?.message ?? '') }
class Slow extends Error { constructor() { super('timeout') } }
const within = <T,>(p: Promise<T>, ms: number) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Slow()), ms); p.then(v => { clearTimeout(t); ok(v) }, e => { clearTimeout(t); no(e) }) })
const NO_WRITE = 'Ohne Internet nicht möglich. Es wurde nichts gespeichert.'

/** Diese Abfragen gibt es auch ohne Verbindung. Der Schlüssel nennt nur, worum es geht, nicht den Zeitraum. */
const KEYS: Partial<Record<keyof Store, (a: unknown[]) => string>> = {
  load: () => 'load', extras: () => 'extras', quotes: a => `quotes:${a[0]}`, history: a => `history:${a[0]}`, fx: a => `fx:${a[0]}`, profiles: a => `profiles:${a[0]}`, earnings: a => `earnings:${a[0]}`,
}
export function offlineStore(store: Store, user: string): Store {
  const last = new Map<string, unknown>()
  void tidy(user)
  const read = async (name: keyof Store, args: unknown[], key: string) => {
    const id = `${user}|${key}`, call = () => (store[name] as (...a: unknown[]) => Promise<unknown>)(...args)
    const now = generation; let problem: unknown
    if (navigator.onLine) try {
      // Bei schlechtem Netz nach zehn Sekunden den letzten Stand zeigen, wenn es einen gibt.
      const slow = name === 'load' && !last.has(id) && !!(await run<IDBValidKey | undefined>('readonly', s => s.getKey(id)))
      const value = await (slow ? within(call(), 10_000) : call())
      if (now !== generation) return value
      if (last.get(id) !== value) { last.set(id, value); void run('readwrite', s => s.put({ key: id, user, at: Date.now(), value })) }
      if (name === 'load') { stamp(id); setSince(null) }
      return value
    } catch (e) { if (!network(e)) throw e; problem = e }
    const [saved, seen] = await Promise.all([run<Entry | undefined>('readonly', s => s.get(id)), run<Entry | undefined>('readonly', s => s.get(id + '|gesehen'))])
    if (name === 'load') setSince(Math.max(saved?.at ?? 0, seen?.at ?? 0))
    if (!saved) throw problem ?? new AppError('Keine Verbindung zum Server. Auf diesem Gerät ist noch kein Stand gespeichert.')
    if (name !== 'quotes') return saved.value
    const q = saved.value as { quotes: Record<string, Quote> }
    return { ...q, quotes: Object.fromEntries(Object.entries(q.quotes).map(([k, v]) => [k, { ...v, stale: true }])) }
  }
  // Der Abgleich alle 30 Sekunden bestätigt den Stand; nur der Zeitpunkt wird dann fortgeschrieben, höchstens einmal je Minute.
  let stamped = 0
  const stamp = (id: string) => { if (Date.now() - stamped > 60_000) { stamped = Date.now(); void run('readwrite', s => s.put({ key: id + '|gesehen', user, at: stamped })) } }
  return new Proxy(store, {
    get(target, name: keyof Store) {
      const f = target[name], key = KEYS[name]
      if (typeof f !== 'function') return f
      if (key) return (...a: unknown[]) => read(name, a, key(a))
      return (...a: unknown[]) => (isOffline() && name !== 'logError' ? Promise.reject(new AppError(NO_WRITE)) : (f as (...x: unknown[]) => Promise<unknown>).apply(target, a))
    },
  })
}
/**
 * Anmeldung aus dem Gerätespeicher. Ist sie abgelaufen, kann Supabase sie ohne Internet nicht erneuern und meldet „nicht angemeldet“,
 * löscht sie aber nur, wenn sie wirklich ungültig ist. Solange sie da ist, darf der letzte Stand gezeigt werden.
 */
export function storedSession(): Session | null {
  try {
    const key = Object.keys(localStorage).find(k => /^sb-.+-auth-token$/.test(k)), s = key ? JSON.parse(localStorage.getItem(key)!) as Session : null
    return s?.user?.id && s.access_token ? s : null
  } catch { return null }
}
