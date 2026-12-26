/** Zeiträume im Kursverlauf und ihre Kursveränderung. Reine Funktionen. */
import type { Series } from './types'

export const RANGES = ['1T', '1W', '1M', '6M', '1J', '3J', '5J', 'Max'] as const
export type Range = (typeof RANGES)[number]
const MONTHS: Partial<Record<Range, number>> = { '1M': 1, '6M': 6, '1J': 12, '3J': 36, '5J': 60 }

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
