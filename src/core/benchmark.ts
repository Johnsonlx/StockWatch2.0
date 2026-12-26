/**
 * Vergleich mit dem Markt.
 *  - Depot: zeitgewichtete Rendite aus buildSeries, Ein- und Auszahlungen verfälschen sie nicht.
 *  - Vergleichswert: in EUR umgerechnet, Ausschüttungen werden am Ex-Tag wieder angelegt.
 *  - Beide starten am selben Tag bei 0 %. Fehlen Daten, gibt es keine Zahl statt einer geschätzten.
 */
import { period, type DayPoint } from './performance'
import { adjusted } from './ranges'
import type { FxTable, History, Quote, Series } from './types'
import { fxAt, lookup } from './valuation'

export const BENCHMARKS = [
  { symbol: 'EUNL.DE', name: 'MSCI World', detail: 'iShares Core ETF, thesaurierend' },
  { symbol: 'VWCE.DE', name: 'FTSE All-World', detail: 'Vanguard ETF, thesaurierend' },
  { symbol: 'SXR8.DE', name: 'S&P 500', detail: 'iShares Core ETF, thesaurierend' },
  { symbol: '^GDAXI', name: 'DAX', detail: 'Index inklusive Dividenden' },
  { symbol: 'IS3N.DE', name: 'Schwellenländer (MSCI EM IMI)', detail: 'iShares Core ETF, thesaurierend' },
]
const MAX_GAP = 10 * 86_400_000

/** Wertentwicklung einer Einmalanlage in EUR mit wiederangelegten Ausschüttungen. */
export function totalReturn(h: History, fx: FxTable, quote?: Quote | null): Series {
  const divs = h.dividends ?? []
  let units = 1, i = 0
  const out: Series = [], closes = adjusted(h, quote && !quote.stale ? quote : null)
  while (i < divs.length && closes[0] && divs[i]![0] <= closes[0][0]) i++
  for (const [date, price] of closes) {
    for (; i < divs.length && divs[i]![0] <= date; i++) units *= 1 + divs[i]![1] / price
    const rate = fxAt(fx, h.currency, date)
    if (rate) out.push([date, (units * price) / rate])
  }
  return out
}
export interface Comparison {
  points: { date: string; value: number; base: number }[]
  from: string; to: string
  portfolio: number; benchmark: number
  /** Unterschied in Prozentpunkten */
  diff: number
  /** erste Buchung liegt erst im gewählten Zeitraum */
  shortened: boolean
  /** Tage ohne investiertes Kapital im Zeitraum */
  idle: number
}
export type CompareResult = Comparison | { problem: string }
export const failed = (r: CompareResult): r is { problem: string } => 'problem' in r

export function compare(series: DayPoint[], bench: Series, from: string | null): CompareResult {
  const p = period(series, from).points
  const start = p[0]
  if (!start || p.length < 2) return { problem: 'Für diesen Zeitraum gibt es noch keine zwei Handelstage im Depot.' }
  const near = (date: string) => { const hit = bench.filter(b => b[0] <= date).at(-1); return hit && Date.parse(date) - Date.parse(hit[0]) <= MAX_GAP ? hit[1] : null }
  const b0 = near(start.date)
  if (b0 == null) return { problem: bench.length ? `Der Vergleichswert hat für den Starttag ${start.date.split('-').reverse().join('.')} keinen Kurs. Seine Historie beginnt am ${bench[0]![0].split('-').reverse().join('.')}. Wähle einen kürzeren Zeitraum oder einen anderen Vergleich.` : 'Für den Vergleichswert gibt es keine Kurse.' }
  const last = p.at(-1)!
  if (near(last.date) == null) return { problem: 'Die Kurse des Vergleichswerts sind nicht aktuell genug für einen Vergleich.' }
  const points = p.map(x => ({ date: x.date, value: (x.index / start.index - 1) * 100, base: (lookup(bench, x.date)! / b0 - 1) * 100 }))
  const end = points.at(-1)!
  return { points, from: start.date, to: end.date, portfolio: end.value, benchmark: end.base, diff: end.value - end.base, shortened: !!from && start.date > from, idle: p.filter(x => x.value === 0).length }
}
