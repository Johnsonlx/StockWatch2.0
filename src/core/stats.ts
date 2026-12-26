/** Kennzahlen abgeschlossener Verkäufe. Ein Trade = eine Verkaufsbuchung. */
import { dec, type ClosedTrade, type Dec, type Income } from './ledger'

export interface TradeStats {
  count: number; wins: number; losses: number; even: number
  profit: Dec; proceeds: Dec; cost: Dec
  roi: Dec | null
  /** Gewinner / alle Trades; ein Ergebnis von exakt 0 zählt nicht als Gewinn */
  winRate: number | null
  avgWin: Dec | null
  avgLoss: Dec | null
  /** Summe Gewinne / Summe Verluste, null ohne Verluste */
  profitFactor: Dec | null
  avgHoldingDays: number | null
  best: ClosedTrade | null
  worst: ClosedTrade | null
}
const sum = (xs: Dec[]) => xs.reduce((s, x) => s.add(x), dec(0))

export function tradeStats(trades: ClosedTrade[]): TradeStats {
  const wins = trades.filter(t => t.profit.gt(0)), losses = trades.filter(t => t.profit.lt(0))
  const won = sum(wins.map(t => t.profit)), lost = sum(losses.map(t => t.profit))
  const profit = sum(trades.map(t => t.profit)), cost = sum(trades.map(t => t.cost))
  const by = [...trades].sort((a, b) => a.profit.cmp(b.profit))
  return {
    count: trades.length, wins: wins.length, losses: losses.length, even: trades.length - wins.length - losses.length,
    profit, cost, proceeds: sum(trades.map(t => t.proceeds)),
    roi: cost.gt(0) ? profit.div(cost).mul(100) : null,
    winRate: trades.length ? (wins.length / trades.length) * 100 : null,
    avgWin: wins.length ? won.div(wins.length) : null,
    avgLoss: losses.length ? lost.div(losses.length) : null,
    profitFactor: lost.lt(0) ? won.div(lost.abs()) : null,
    avgHoldingDays: trades.length ? Math.round(trades.reduce((s, t) => s + t.holdingDays, 0) / trades.length) : null,
    best: by.at(-1) ?? null, worst: by[0] ?? null,
  }
}

export interface Bucket { key: string; profit: Dec; income: Dec }
/** Ergebnis je Monat (JJJJ-MM) oder Jahr (JJJJ), lückenlos von der ersten bis zur letzten Buchung. */
export function buckets(trades: ClosedTrade[], income: Income[], unit: 'month' | 'year', until: string): Bucket[] {
  const len = unit === 'month' ? 7 : 4
  const all = [...trades, ...income].map(x => x.date).sort()
  if (!all.length) return []
  const out: Bucket[] = []
  let y = Number(all[0]!.slice(0, 4)), m = Number(all[0]!.slice(5, 7))
  const end = [until, all.at(-1)!].sort().at(-1)!.slice(0, len)
  for (;;) {
    const key = unit === 'month' ? `${y}-${String(m).padStart(2, '0')}` : String(y)
    if (key > end) break
    out.push({ key, profit: sum(trades.filter(t => t.date.startsWith(key)).map(t => t.profit)), income: sum(income.filter(i => i.date.startsWith(key)).map(i => i.gross)) })
    if (unit === 'year' || ++m > 12) { m = 1; y++ }
  }
  return out
}
