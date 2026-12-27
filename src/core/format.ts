import { dec, type Dec } from './ledger'
type N = Dec | number | string | null | undefined
const MINUS = '\u2212'
export const DASH = '\u2013'

/** Privatmodus: Beträge und Stückzahlen werden nur in der Anzeige ersetzt, nie in den Daten. */
export const MASK = '••••••'
let hidden = false
const watchers = new Set<() => void>()
export const isPrivate = () => hidden
export function setPrivate(v: boolean) { hidden = v; watchers.forEach(f => f()) }
export const onPrivate = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f) } }

export function num(v: N, digits = 2, max = digits): string {
  if (v == null || v === '') return DASH
  const n = Number(v)
  if (!Number.isFinite(n)) return DASH
  const s = Math.abs(n).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: max })
  return n < 0 && /[1-9]/.test(s) ? MINUS + s : s
}
const plus = (v: N, s: string) => (v != null && Number(v) > 0 && /[1-9]/.test(s) ? '+' + s : s)
export const eur = (v: N, digits = 2) => (v == null ? DASH : (hidden ? MASK : num(v, digits)) + '\u00a0€')
export const eurSigned = (v: N) => plus(v, eur(v))
export const pct = (v: N, digits = 2) => (v == null ? DASH : num(v, digits) + '\u00a0%')
export const pctSigned = (v: N) => plus(v, pct(v))
export const qty = (v: N) => (hidden && v != null ? MASK : num(v, 0, 6))
export const money = (v: N, currency: string) => {
  if (v == null) return DASH
  return num(v, 2, Math.abs(Number(v)) < 10 ? 4 : 2) + '\u00a0' + (currency === 'EUR' ? '€' : currency)
}
/** Eigener Betrag in beliebiger Währung. Börsenkurse je Stück sind öffentlich und nutzen `money`. */
export const amount = (v: N, currency: string) => (hidden && v != null ? `${MASK}\u00a0${currency === 'EUR' ? '€' : currency}` : money(v, currency))
export const day = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
export const moment = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const todayIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Liest deutsche Zahleneingaben. "1.234" ist mehrdeutig (Tausend oder 1,234 Stück) und wird
 * abgelehnt statt geraten.
 */
export function parseNumber(input: string): { value: string } | { error: string } {
  const s = input.trim().replace(/[\s\u00a0]/g, '')
  if (!s) return { error: 'Bitte eine Zahl eingeben.' }
  if (/^\d{1,3}\.\d{3}$/.test(s) && !s.startsWith('0.')) return { error: `„${s}“ ist mehrdeutig. Bitte ${s.replace('.', '')} oder ${s.replace('.', ',')} schreiben.` }
  let n = s
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) n = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d*,\d+$/.test(s)) n = s.replace(',', '.')
  if (!/^\d*\.?\d+$/.test(n)) return { error: 'Das ist keine gültige Zahl.' }
  return { value: dec(n).toFixed() }
}
export const toInput = (v: string | null | undefined) => (v == null ? '' : dec(v).toFixed().replace('.', ','))
export const tone = (v: N) => (v == null || Number(v) === 0 ? '' : Number(v) > 0 ? 'pos' : 'neg')

/** „1 Buchung“, „3 Buchungen“ */
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
