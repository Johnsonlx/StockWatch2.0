import { useSyncExternalStore } from 'react'
import { isPrivate, onPrivate, setPrivate } from '../core/format'

const KEY = 'stockwatch.privat'
const apply = (v: boolean) => { setPrivate(v); document.documentElement.toggleAttribute('data-private', v) }
/** Vor dem ersten Zeichnen, damit nach dem Neuladen kein Betrag aufblitzt. */
export function startPrivacy() { try { apply(localStorage.getItem(KEY) === '1') } catch { apply(false) } }
export function togglePrivate() {
  apply(!isPrivate())
  try { localStorage.setItem(KEY, isPrivate() ? '1' : '0') } catch { /* Speicher gesperrt: gilt nur für diese Sitzung */ }
}
export const usePrivate = () => useSyncExternalStore(onPrivate, isPrivate)
