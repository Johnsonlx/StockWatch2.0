/**
 * Zeitreihe und Renditen des Depots.
 *  - Zufluss  = Kaufkosten inkl. Gebühr, Abfluss = Verkaufserlös / Dividende nach Gebühr.
 *  - Zeitgewichtete Rendite (TTWROR): r = (Wert_t + Abfluss_t) / (Wert_{t-1} + Zufluss_t) - 1, verkettet.
 *  - Interner Zinsfuß (IZF): Jahreszins, bei dem alle Zahlungen und der Endwert den Barwert 0 ergeben.
 */
import { compareTx, dec, eurValue, sortTx } from './ledger'
import type { FxTable, History, Security, Transaction } from './types'
import { fxAt, lookup } from './valuation'

export interface DayPoint {
  date: string
  value: number
  /** Einstand der offenen Stücke (FIFO) */
  invested: number
  inflow: number
  outflow: number
  /** kumulierte zeitgewichtete Rendite als Faktor */
  index: number
}
export interface SeriesResult { points: DayPoint[]; missing: string[] }

/** Tagesreihe ab der ersten Buchung. Tage, an denen für ein gehaltenes Papier kein Kurs existiert, werden ausgelassen. */
export function buildSeries(securities: Security[], transactions: Transaction[], history: Record<string, History>, fx: FxTable, today: string, live: Record<string, { price: number; currency: string }> = {}): SeriesResult {
  const txs = sortTx(transactions)
  if (!txs.length) return { points: [], missing: [] }
  const symbolOf = new Map(securities.map(s => [s.id, s.symbol]))
  const start = txs[0]!.trade_date
  const dates = new Set<string>([today])
  for (const t of txs) if (t.trade_date <= today) dates.add(t.trade_date)
  for (const h of Object.values(history)) for (const [d] of h.closes) if (d >= start && d <= today) dates.add(d)

  type Lot = { q: number; c: number }
  const held = new Map<string, Lot[]>()
  const missing = new Set<string>()
  const points: DayPoint[] = []
  let i = 0, index = 1, previous = 0, inflow = 0, outflow = 0

  for (const date of [...dates].sort()) {
    while (i < txs.length && txs[i]!.trade_date <= date) {
      const t = txs[i++]!
      let lots = held.get(t.security_id) ?? []
      const eur = eurValue(t).toNumber()
      if (t.kind === 'split') lots = lots.map(l => ({ q: l.q * Number(t.ratio), c: l.c }))
      else if (t.kind === 'buy') { lots = [...lots, { q: Number(t.quantity), c: eur }]; inflow += eur }
      else if (t.kind === 'dividend') outflow += eur
      else {
        outflow += eur
        let open = Number(t.quantity)
        const rest: Lot[] = []
        for (const l of lots) {
          const take = Math.min(open, l.q)
          open -= take
          if (l.q - take > 1e-9) rest.push({ q: l.q - take, c: l.c * (1 - take / l.q) })
        }
        lots = rest
      }
      held.set(t.security_id, lots)
    }
    let value = 0, invested = 0, complete = true
    for (const [id, lots] of held) {
      if (!lots.length) continue
      const symbol = symbolOf.get(id) ?? ''
      const h = history[symbol]
      const now = date === today ? live[symbol] : undefined
      const price = now?.price ?? lookup(h?.closes, date)
      const rate = fxAt(fx, now?.currency ?? h?.currency ?? '', date)
      if (price == null || !rate) { complete = false; missing.add(symbol); continue }
      for (const l of lots) { value += (l.q * price) / rate; invested += l.c }
    }
    if (!complete) continue // Zahlungen bleiben gesammelt und zählen beim nächsten vollständigen Tag
    const base = previous + inflow
    if (base > 0) index *= (value + outflow) / base
    points.push({ date, value, invested, inflow, outflow, index })
    previous = value; inflow = 0; outflow = 0
  }
  return { points, missing: [...missing] }
}

export interface PeriodResult { points: DayPoint[]; gain: number; ttwror: number }
/** Ergebnis ab `from`. Vergleichswert ist der letzte Stand VOR dem Zeitraum. */
export function period(points: DayPoint[], from: string | null): PeriodResult {
  let first = from ? points.findIndex(p => p.date >= from) : 0
  if (first < 0) first = points.length
  const inside = points.slice(first)
  const before = first > 0 ? points[first - 1]! : null
  const last = inside.at(-1)
  if (!last) return { points: before ? [before] : [], gain: 0, ttwror: 0 }
  const gain = last.value - (before?.value ?? 0) + inside.reduce((s, p) => s + p.outflow - p.inflow, 0)
  return { points: before ? [before, ...inside] : inside, gain, ttwror: (last.index / (before?.index ?? 1) - 1) * 100 }
}

/** Interner Zinsfuß p. a. in %; null, wenn nicht bestimmbar oder Zeitraum unter einem Jahr. */
export function irr(transactions: Transaction[], endValue: number, today: string): number | null {
  const flows = transactions.filter(t => t.kind !== 'split' && t.trade_date <= today)
    .sort(compareTx)
    .map(t => ({ date: t.trade_date, v: (t.kind === 'buy' ? eurValue(t).neg() : eurValue(t)).toNumber() }))
  if (!flows.length) return null
  const t0 = Date.parse(flows[0]!.date)
  const years = (d: string) => (Date.parse(d) - t0) / (365 * 86_400_000)
  if (years(today) < 1) return null
  flows.push({ date: today, v: endValue })
  const npv = (r: number) => flows.reduce((s, f) => s + f.v / Math.pow(1 + r, years(f.date)), 0)
  let lo = -0.9999, hi = 10
  if (npv(lo) * npv(hi) > 0) return null
  for (let n = 0; n < 200; n++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid }
  return ((lo + hi) / 2) * 100
}

/** Splits laut Datenquelle, die im Zeitraum des Bestands liegen und noch nicht gebucht sind. */
export function unbookedSplits(transactions: Transaction[], h: History | undefined): [string, number][] {
  if (!h) return []
  const txs = sortTx(transactions)
  return h.splits.filter(([date, ratio]) => {
    if (txs.some(t => t.kind === 'split' && Math.abs(Date.parse(t.trade_date) - Date.parse(date)) <= 7 * 86_400_000 && dec(t.ratio).eq(ratio))) return false
    let q = dec(0)
    for (const t of txs) {
      if (t.trade_date >= date) break
      if (t.kind === 'buy') q = q.add(dec(t.quantity))
      else if (t.kind === 'sell') q = q.sub(dec(t.quantity))
      else if (t.kind === 'split') q = q.mul(dec(t.ratio))
    }
    return q.gt(0)
  })
}
