/**
 * Zeitreihe und Renditen des Depots.
 *  - Zufluss  = Kaufkosten inkl. Gebühr, Abfluss = Verkaufserlös / Dividende nach Gebühr.
 *  - Zeitgewichtete Rendite (TTWROR): r = (Wert_t + Abfluss_t) / (Wert_{t-1} + Zufluss_t) - 1, verkettet.
 *  - Mit Verrechnungskonto gehört das Guthaben zum Wert, und nur Ein- und Auszahlungen sind Zu- und Abflüsse.
 *  - Interner Zinsfuß (IZF): Jahreszins, bei dem alle Zahlungen und der Endwert den Barwert 0 ergeben.
 */
import { cashOn, entryCash, NO_BOOK, txCash, type Book } from './cash'
import { change, compareTx, dec, eurValue, hasMoney, inDepot, sortTx } from './ledger'
import type { FxTable, History, Security, Transaction } from './types'
import { fxAt, lookup } from './valuation'

export interface DayPoint {
  date: string
  value: number
  /** Kaufwert der offenen Stücke (FIFO) */
  invested: number
  inflow: number
  outflow: number
  /** kumulierte zeitgewichtete Rendite als Faktor */
  index: number
}
export interface SeriesResult { points: DayPoint[]; missing: string[]; /** ohne Kursverlauf, mit dem letzten eigenen Kauf- oder Verkaufskurs gerechnet */ own: string[]; /** Kontostand war so weit im Minus, dass an diesen Tagen keine Rendite berechenbar ist */ negative: boolean }

/**
 * Tagesreihe ab der ersten Buchung. Fehlt für ein gehaltenes Papier der Kurs, gilt der letzte eigene Kauf- oder Verkaufskurs,
 * solange solche Papiere unter fünf Prozent des Werts ausmachen. Sonst wird der Tag ausgelassen.
 * `transactions` sind immer alle Buchungen; die Ansicht steht in `book.depot`.
 */
export function buildSeries(securities: Security[], transactions: Transaction[], history: Record<string, History>, fx: FxTable, today: string, live: Record<string, { price: number; currency: string }> = {}, book: Book = NO_BOOK): SeriesResult {
  const txs = sortTx(transactions), info = new Map(book.depots.map(d => [d.id, d])), view = book.depot, seen = (id: string) => view === null || id === view
  const entries = book.cash.filter(e => seen(e.depot_id) && cashOn(info.get(e.depot_id), e.entry_date)).sort((a, b) => (a.entry_date < b.entry_date ? -1 : a.entry_date > b.entry_date ? 1 : 0))
  const relevant = view === null ? txs : txs.filter(t => t.kind !== 'split' && inDepot(t, view))
  const start = [relevant[0]?.trade_date, entries[0]?.entry_date].filter(x => x !== undefined).sort()[0]
  if (!start) return { points: [], missing: [], own: [], negative: false }
  const symbolOf = new Map(securities.map(s => [s.id, s.symbol]))
  const dates = new Set<string>([today])
  for (const t of relevant) if (t.trade_date <= today) dates.add(t.trade_date)
  for (const e of entries) if (e.entry_date <= today) dates.add(e.entry_date)
  for (const h of Object.values(history)) for (const [d] of h.closes) if (d >= start && d <= today) dates.add(d)

  type Lot = { q: number; c: number; date: string; n: number }
  /** Aktie -> Depot -> offene Kauflots */
  const held = new Map<string, Map<string, Lot[]>>()
  const missing = new Set<string>(), own = new Set<string>(), traded = new Map<string, number>() // letzter eigener Kurs je Aktie in Euro
  const points: DayPoint[] = []
  let i = 0, e = 0, n = 0, index = 1, previous = 0, inflow = 0, outflow = 0, balance = 0, paid = 0, negative = false
  const take = (lots: Lot[], quantity: number) => {
    let open = quantity
    const rest: Lot[] = [], taken: Lot[] = []
    for (const l of lots) {
      const q = Math.min(open, l.q)
      open -= q
      if (q > 0) taken.push({ ...l, q, c: l.c * (q / l.q) })
      if (l.q - q > 1e-9) rest.push({ ...l, q: l.q - q, c: l.c * (1 - q / l.q) })
    }
    return { rest, taken }
  }

  for (const date of [...dates].sort()) {
    while (i < txs.length && txs[i]!.trade_date <= date) {
      const t = txs[i++]!, mine = seen(t.depot_id), eur = eurValue(t).toNumber(), onCash = cashOn(info.get(t.depot_id), t.trade_date)
      let per = held.get(t.security_id)
      if (!per) held.set(t.security_id, (per = new Map()))
      const lots = per.get(t.depot_id) ?? []
      if (t.kind === 'buy' || t.kind === 'sell') traded.set(t.security_id, dec(t.price).div(dec(t.fx_rate)).toNumber())
      else if (t.kind === 'split' && traded.has(t.security_id)) traded.set(t.security_id, traded.get(t.security_id)! / Number(t.ratio))
      if (onCash && mine) balance += txCash(t).toNumber()
      if (t.kind === 'split') for (const [d, ls] of per) per.set(d, ls.map(l => ({ ...l, q: l.q * Number(t.ratio) })))
      else if (t.kind === 'buy') { per.set(t.depot_id, [...lots, { q: Number(t.quantity), c: eur, date: t.trade_date, n: n++ }]); if (mine && !onCash) inflow += eur }
      else if (t.kind === 'dividend') { if (mine && !onCash) outflow += eur }
      else if (t.kind === 'sell') { per.set(t.depot_id, take(lots, Number(t.quantity)).rest); if (mine && !onCash) outflow += eur }
      else {
        const { rest, taken } = take(lots, Number(t.quantity)), to = t.to_depot_id!
        per.set(t.depot_id, rest)
        per.set(to, [...(per.get(to) ?? []), ...taken].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n)))
        // Nur in der Ansicht eines Depots ist der Übertrag ein Zu- oder Abfluss, bewertet zum Kurs des Tages.
        if (view !== null && t.depot_id !== to) {
          const h = history[symbolOf.get(t.security_id) ?? ''], price = lookup(h?.closes, t.trade_date), rate = fxAt(fx, h?.currency ?? '', t.trade_date)
          const worth = price != null && rate ? (Number(t.quantity) * price) / rate : taken.reduce((s, l) => s + l.c, 0)
          if (to === view) inflow += worth
          else if (t.depot_id === view) outflow += worth
        }
      }
    }
    for (; e < entries.length && entries[e]!.entry_date <= date; e++) {
      const x = entries[e]!, v = entryCash(x).toNumber()
      balance += v
      if (x.kind === 'deposit' || x.kind === 'withdrawal') paid += v
    }
    let value = balance, invested = balance, complete = true, guessed = 0
    const without = new Set<string>()
    for (const [id, per] of held) for (const [depot, lots] of per) {
      if (!lots.length || !seen(depot)) continue
      const symbol = symbolOf.get(id) ?? ''
      const h = history[symbol]
      const now = date === today ? live[symbol] : undefined
      const price = now?.price ?? lookup(h?.closes, date)
      const rate = fxAt(fx, now?.currency ?? h?.currency ?? '', date)
      const last = price == null ? traded.get(id) : undefined
      if (last !== undefined) { without.add(symbol); for (const l of lots) { value += l.q * last; guessed += l.q * last; invested += l.c } continue }
      if (price == null || !rate) { complete = false; missing.add(symbol); continue }
      for (const l of lots) { value += (l.q * price) / rate; invested += l.c }
    }
    if (guessed > 0 && guessed > 0.05 * value) { complete = false; without.forEach(s => missing.add(s)) } else if (complete) without.forEach(s => own.add(s))
    if (!complete) continue // Zahlungen bleiben gesammelt und zählen beim nächsten vollständigen Tag
    // Ein- und Auszahlungen desselben Tages heben sich auf, etwa beim Umbuchen zwischen zwei Depots.
    if (paid > 0) inflow += paid; else outflow -= paid
    const base = previous + inflow
    if (base > 0 && value + outflow >= 0) index *= (value + outflow) / base
    else if (base < -0.005 || value + outflow < -0.005) negative = true
    points.push({ date, value, invested, inflow, outflow, index })
    previous = value; inflow = 0; outflow = 0; paid = 0
  }
  return { points, missing: [...missing], own: [...own], negative }
}

export interface PeriodResult { points: DayPoint[]; gain: number; ttwror: number; /** points[0] ist der Stand vor dem Zeitraum */ before: boolean }
/** Ergebnis ab `from`. Vergleichswert ist der letzte Stand VOR dem Zeitraum. */
export function period(points: DayPoint[], from: string | null): PeriodResult {
  let first = from ? points.findIndex(p => p.date >= from) : 0
  if (first < 0) first = points.length
  const inside = points.slice(first)
  const before = first > 0 ? points[first - 1]! : null
  const last = inside.at(-1)
  if (!last) return { points: before ? [before] : [], gain: 0, ttwror: 0, before: !!before }
  const gain = last.value - (before?.value ?? 0) + inside.reduce((s, p) => s + p.outflow - p.inflow, 0)
  return { points: before ? [before, ...inside] : inside, gain, ttwror: (last.index / (before?.index ?? 1) - 1) * 100, before: !!before }
}
/** Aufgelaufener Gewinn in Euro. Käufe und Einzahlungen verändern ihn nicht; der letzte Wert ist der Gewinn des Zeitraums. */
export function gainCurve(p: PeriodResult): { date: string; value: number }[] {
  let sum = 0, last = p.before ? p.points[0]!.value : 0
  return p.points.map((x, i) => { if (i || !p.before) { sum += x.value + x.outflow - x.inflow - last; last = x.value } return { date: x.date, value: sum } })
}

/**
 * Interner Zinsfuß p. a. in %; null, wenn nicht bestimmbar oder Zeitraum unter einem Jahr.
 * Mit Verrechnungskonto zählen dort nur Ein- und Auszahlungen; `endValue` enthält dann das Guthaben.
 */
export function irr(transactions: Transaction[], endValue: number, today: string, book: Book = NO_BOOK): number | null {
  const info = new Map(book.depots.map(d => [d.id, d])), seen = (id: string) => book.depot === null || id === book.depot
  // Für ein einzelnes Depot mit Überträgen fehlt der Marktwert am Übertragstag.
  if (book.depot !== null && transactions.some(t => t.kind === 'transfer' && inDepot(t, book.depot))) return null
  const flows = [
    ...transactions.filter(t => hasMoney(t) && t.trade_date <= today && seen(t.depot_id) && !cashOn(info.get(t.depot_id), t.trade_date))
      .sort(compareTx)
      .map(t => ({ date: t.trade_date, v: (t.kind === 'buy' ? eurValue(t).neg() : eurValue(t)).toNumber() })),
    ...book.cash.filter(e => (e.kind === 'deposit' || e.kind === 'withdrawal') && e.entry_date <= today && seen(e.depot_id) && cashOn(info.get(e.depot_id), e.entry_date))
      .map(e => ({ date: e.entry_date, v: entryCash(e).neg().toNumber() })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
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
      q = t.kind === 'split' ? q.mul(dec(t.ratio)) : q.add(change(t, null))
    }
    return q.gt(0)
  })
}
