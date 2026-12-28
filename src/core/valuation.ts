/** Bewertung offener Bestände. Fehlt Kurs oder Währungskurs, bleibt der Wert `null` - nie 0 und nie 1:1. */
import { buildLedger, dec, inDepot, type Dec, type Ledger } from './ledger'
import type { FxTable, Quote, Security, Series, Transaction } from './types'

/** letzter Wert am oder vor `date` */
export function lookup(series: Series | undefined, date: string): number | null {
  if (!series?.length) return null
  let lo = 0, hi = series.length - 1, hit = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (series[mid]![0] <= date) { hit = mid; lo = mid + 1 } else hi = mid - 1
  }
  return hit < 0 ? null : series[hit]![1]
}
export function fxAt(fx: FxTable, currency: string, date: string): number | null {
  return currency === 'EUR' ? 1 : lookup(fx[currency], date)
}

export interface Position {
  security: Security
  /** gewähltes Depot, null = alle zusammen */
  depot: string | null
  ledger: Ledger
  transactions: Transaction[]
  quote: Quote | null
  /** aktueller Umrechnungskurs, Einheiten je EUR */
  fx: number | null
  value: Dec | null
  unrealized: Dec | null
  unrealizedPct: Dec | null
  dayChange: Dec | null
  dayPct: number | null
  /** realisiert + Dividenden + nicht realisiert */
  total: Dec | null
  sellTargetHit: boolean
  buyTargetHit: boolean
}

export function buildPositions(securities: Security[], transactions: Transaction[], quotes: Record<string, Quote>, fx: FxTable, today: string, depot: string | null = null): Position[] {
  const bySecurity = new Map<string, Transaction[]>()
  for (const t of transactions) {
    const list = bySecurity.get(t.security_id)
    if (list) list.push(t); else bySecurity.set(t.security_id, [t])
  }
  return securities.map(security => {
    const txs = bySecurity.get(security.id) ?? []
    const ledger = buildLedger(txs, depot)
    const quote = quotes[security.symbol] ?? null
    const rate = quote ? fxAt(fx, quote.currency, today) : null
    const open = ledger.quantity.gt(0)
    const value = !open ? dec(0) : quote && rate ? ledger.quantity.mul(quote.price).div(rate) : null
    const unrealized = value ? value.sub(ledger.cost) : null
    const dayPct = quote?.previousClose ? (quote.price / quote.previousClose - 1) * 100 : null
    const dayChange = !open ? dec(0) : quote?.previousClose && rate ? ledger.quantity.mul(dec(quote.price).sub(quote.previousClose)).div(rate) : null
    return {
      security, depot, ledger, transactions: depot === null ? txs : txs.filter(t => inDepot(t, depot)), quote, fx: rate, value, unrealized, dayChange, dayPct,
      unrealizedPct: unrealized && ledger.cost.gt(0) ? unrealized.div(ledger.cost).mul(100) : null,
      total: unrealized ? unrealized.add(ledger.realized).add(ledger.dividends) : null,
      sellTargetHit: open && !!quote && !!security.sell_target && dec(security.sell_target).lte(quote.price),
      buyTargetHit: !!quote && !!security.buy_target && dec(security.buy_target).gte(quote.price),
    }
  })
}

export interface Totals {
  cost: Dec; value: Dec; unrealized: Dec; unrealizedPct: Dec | null; dayChange: Dec; dayPct: Dec | null
  realized: Dec; dividends: Dec; openCount: number
  /** offene Positionen ohne Kurs; sie fehlen in value/unrealized/dayChange */
  missing: Position[]
  /** Einstand nur der bewerteten Positionen */
  valuedCost: Dec
}
export function totals(positions: Position[]): Totals {
  const open = positions.filter(p => p.ledger.quantity.gt(0))
  const valued = open.filter(p => p.value)
  const sum = (xs: (Dec | null)[]) => xs.reduce<Dec>((s, x) => (x ? s.add(x) : s), dec(0))
  const value = sum(valued.map(p => p.value))
  const valuedCost = sum(valued.map(p => p.ledger.cost))
  const unrealized = value.sub(valuedCost)
  const dayChange = sum(valued.map(p => p.dayChange))
  const before = value.sub(dayChange)
  return {
    cost: sum(open.map(p => p.ledger.cost)), value, valuedCost, unrealized, dayChange,
    unrealizedPct: valuedCost.gt(0) ? unrealized.div(valuedCost).mul(100) : null,
    dayPct: before.gt(0) ? dayChange.div(before).mul(100) : null,
    realized: sum(positions.map(p => p.ledger.realized)),
    dividends: sum(positions.map(p => p.ledger.dividends)),
    openCount: open.length, missing: open.filter(p => !p.value),
  }
}
