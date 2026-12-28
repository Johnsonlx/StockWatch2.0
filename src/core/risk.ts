/**
 * Risikokennzahlen eines Zeitraums. Grundlage ist allein die zeitgewichtete Rendite (`index`), nie der Depotwert:
 * Ein- und Auszahlungen, Käufe und Verkäufe verfälschen deshalb nichts. Regeln siehe docs/BERECHNUNG.md.
 */
import type { DayPoint } from './performance'

/** Unter so vielen Handelstagen wäre das Ergebnis Zufall. */
export const MIN_DAYS = 20
export interface Drawdown { pct: number; /** letzter Höchststand davor */ peak: string | null; low: string | null; /** erster Tag, an dem der Höchststand wieder erreicht war */ recovered: string | null }
export interface MonthReturn { month: string; pct: number }
export interface Risk { /** ausgewertete Handelstage mit Bestand */ days: number; drawdown: Drawdown | null; volatility: number | null; /** volle Kalendermonate */ months: number; best: MonthReturn | null; worst: MonthReturn | null }

const weekend = (iso: string) => new Date(iso + 'T12:00:00Z').getUTCDay() % 6 === 0

/** `points` aus period(): Der erste Punkt ist der Stand vor dem Zeitraum. */
export function risk(points: readonly DayPoint[]): Risk {
  const p = points.filter((x, i) => i === 0 || !weekend(x.date))
  const active = (i: number) => p[i - 1]!.value > 0 || p[i]!.inflow > 0
  const returns: number[] = []
  for (let i = 1; i < p.length; i++) if (active(i) && p[i - 1]!.index > 0) returns.push(p[i]!.index / p[i - 1]!.index - 1)
  const enough = returns.length >= MIN_DAYS

  let drawdown: Drawdown | null = null
  if (enough) {
    let top = p[0]!, high = top.index
    drawdown = { pct: 0, peak: null, low: null, recovered: null }
    for (const x of p) {
      if (x.index >= top.index) { if (drawdown.peak && !drawdown.recovered && x.index >= high) drawdown.recovered = x.date; top = x }
      else if ((x.index / top.index - 1) * 100 < drawdown.pct) { drawdown = { pct: (x.index / top.index - 1) * 100, peak: top.date, low: x.date, recovered: null }; high = top.index }
    }
  }
  let volatility: number | null = null
  if (enough) {
    const mean = returns.reduce((s, r) => s + r, 0) / returns.length
    volatility = Math.sqrt((returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1)) * 252) * 100
  }

  // Ein Monat zählt, wenn es einen Stand davor und einen danach gibt und in ihm etwas im Depot lag.
  const months: MonthReturn[] = [], last = p.at(-1)?.date.slice(0, 7)
  for (let i = 1; i < p.length;) {
    const month = p[i]!.date.slice(0, 7), before = p[i - 1]!
    let held = false, end = i
    for (; end < p.length && p[end]!.date.startsWith(month); end++) held ||= active(end)
    if (held && month !== last && !before.date.startsWith(month) && before.index > 0) months.push({ month, pct: (p[end - 1]!.index / before.index - 1) * 100 })
    i = end
  }
  const sorted = months.length > 1 ? [...months].sort((a, b) => b.pct - a.pct) : []
  return { days: returns.length, drawdown, volatility, months: months.length, best: sorted[0] ?? null, worst: sorted.at(-1) ?? null }
}
