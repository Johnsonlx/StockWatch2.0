/** Jahresbericht. Alle Summen entstehen aus denselben Verkäufen, Dividenden und Tageswerten wie auf den Seiten der App. */
import { dec, type ClosedTrade, type Dec, type Income } from './ledger'
import { period, type DayPoint } from './performance'
import { tradeStats, type TradeStats } from './stats'
import type { CashEntry, Transaction } from './types'

export interface YearReport {
  year: number
  /** letzter Stand vor dem Jahr und letzter Stand im Jahr; null, wenn es keinen gibt */
  start: { date: string; value: number } | null
  end: { date: string; value: number } | null
  inflow: number; outflow: number; change: number; ttwror: number
  trades: ClosedTrade[]; stats: TradeStats
  income: Income[]; gross: Dec; net: Dec
  interest: Dec
  fees: { buy: Dec; sell: Dec; dividend: Dec; cash: Dec }; feeSum: Dec
  taxes: { buy: Dec; sell: Dec; dividend: Dec; cash: Dec }; taxSum: Dec
}
const sum = (xs: Dec[]) => xs.reduce<Dec>((s, x) => s.add(x), dec(0))
const asc = (a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

export function yearReport({ year, trades, income, transactions, cash, points }: { year: number; trades: readonly ClosedTrade[]; income: readonly Income[]; transactions: readonly Transaction[]; cash: readonly CashEntry[]; points: DayPoint[] }): YearReport {
  const y = String(year), own = trades.filter(t => t.date.startsWith(y)).sort(asc), inc = income.filter(i => i.date.startsWith(y)).sort(asc), txs = transactions.filter(t => t.trade_date.startsWith(y)), entries = cash.filter(e => e.entry_date.startsWith(y))
  const known = points.filter(p => p.date <= `${y}-12-31`), before = known.filter(p => p.date < `${y}-01-01`).at(-1), inside = known.filter(p => p.date >= `${y}-01-01`), last = inside.at(-1)
  const p = period(known, `${y}-01-01`), of = (kind: string, field: 'fee' | 'tax') => sum(txs.filter(t => t.kind === kind).map(t => dec(t[field])))
  const fees = { buy: of('buy', 'fee'), sell: of('sell', 'fee'), dividend: of('dividend', 'fee'), cash: sum(entries.filter(e => e.kind === 'fee').map(e => dec(e.amount))) }
  const taxes = { buy: of('buy', 'tax'), sell: of('sell', 'tax'), dividend: of('dividend', 'tax'), cash: sum(entries.filter(e => e.kind === 'interest').map(e => dec(e.tax))) }
  const at = (d: DayPoint | undefined) => (d ? { date: d.date, value: d.value } : null)
  return {
    year, start: at(before), end: at(last), inflow: inside.reduce((s, d) => s + d.inflow, 0), outflow: inside.reduce((s, d) => s + d.outflow, 0), change: p.gain, ttwror: p.ttwror,
    trades: own, stats: tradeStats(own), income: inc, gross: sum(inc.map(i => i.gross)), net: sum(inc.map(i => i.net)), interest: sum(entries.filter(e => e.kind === 'interest').map(e => dec(e.amount))),
    fees, feeSum: sum(Object.values(fees)), taxes, taxSum: sum(Object.values(taxes)),
  }
}
