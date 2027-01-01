/** Zeiträume im Kursverlauf und ihre Kursveränderung. Reine Funktionen. */
import type { History, Quote, Series } from './types'

export const RANGES = ['1T', '1W', '1M', '3M', '6M', '1J', '3J', '5J', 'Max'] as const
export type Range = (typeof RANGES)[number]
const MONTHS: Partial<Record<Range, number>> = { '1M': 1, '3M': 3, '6M': 6, '1J': 12, '3J': 36, '5J': 60 }

export interface Window {
  points: Series
  /** Vergleichskurs für die Veränderung */
  base: number
}
/** Stichtag n Monate vor `today`; am Monatsende auf den letzten Tag des Zielmonats begrenzt. */
export function monthsBefore(today: string, months: number): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10)
}
/**
 * Ausschnitt aus Tagesschlusskursen (bereits auf heutigen Split-Stand gebracht).
 * null, wenn die Historie nicht bis zum Stichtag zurückreicht: keine Prozentzahl über einen kürzeren Zeitraum.
 */
export function windowOf(closes: Series, range: Range, today: string): Window | null {
  if (closes.length < 2) return null
  if (range === 'Max') return { points: closes, base: closes[0]![1] }
  const months = MONTHS[range]
  if (!months) return null
  const start = monthsBefore(today, months)
  let i = -1
  while (i + 1 < closes.length && closes[i + 1]![0] <= start) i++
  if (i < 0) return null
  const points = closes.slice(i)
  return points.length > 1 ? { points, base: points[0]![1] } : null
}
export const change = (w: Window) => (w.points.at(-1)![1] / w.base - 1) * 100

/** Schlusskurse auf heutigem Split-Stand, auf Wunsch bis zum aktuellen Kurs verlängert. */
export function adjusted(h: History | undefined, quote?: Quote | null): Series {
  if (!h) return []
  const out: Series = h.closes.map(([date, v]) => [date, h.splits.length ? v / h.splits.filter(s => s[0] > date).reduce((f, s) => f * s[1], 1) : v])
  const now = quote?.asOf.slice(0, 10)
  if (quote && now && out.length && quote.currency === h.currency) {
    if (out.at(-1)![0] < now) out.push([now, quote.price])
    else if (out.at(-1)![0] === now) out[out.length - 1] = [now, quote.price]
  }
  return out
}
/** Ausschnitt der letzten n Tage; null, wenn die Historie dafür nicht reicht. */
export function lastDays(closes: Series, days: number, today: string): Window | null {
  const start = new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10)
  let i = -1
  while (i + 1 < closes.length && closes[i + 1]![0] <= start) i++
  const points = closes.slice(Math.max(i, 0))
  return i >= 0 && points.length > 1 ? { points, base: points[0]![1] } : null
}
