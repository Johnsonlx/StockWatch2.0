/** Sparpläne: Termine, Handelstag und Vorschlag. Gebucht wird nie automatisch. */
import Decimal from 'decimal.js'
import { dec, eurValue, type Dec } from './ledger'
import type { FxTable, PlanRun, Quote, Rhythm, SavingsPlan, Series, Transaction } from './types'
import { fxAt } from './valuation'

export const RHYTHMS: Record<Rhythm, string> = { week: 'jede Woche', two_weeks: 'alle zwei Wochen', month: 'jeden Monat', two_months: 'alle zwei Monate', quarter: 'jedes Quartal', half_year: 'jedes halbe Jahr' }
const DAYS: Partial<Record<Rhythm, number>> = { week: 7, two_weeks: 14 }
const MONTHS: Partial<Record<Rhythm, number>> = { month: 1, two_months: 2, quarter: 3, half_year: 6 }
const DAY = 86_400_000
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)

/** n-ter Termin. Der 31. wird in kürzeren Monaten zum letzten Tag und danach wieder zum 31. */
function nth(p: Pick<SavingsPlan, 'rhythm' | 'start_date'>, n: number): string {
  const days = DAYS[p.rhythm]
  if (days) return iso(Date.parse(p.start_date) + n * days * DAY)
  const [y, m, d] = p.start_date.split('-').map(Number) as [number, number, number], month = m - 1 + n * MONTHS[p.rhythm]!
  return iso(Date.UTC(y, month, Math.min(d, new Date(Date.UTC(y, month + 1, 0)).getUTCDate())))
}
/** Kalendertermine bis einschließlich `until` */
export function dueDates(p: Pick<SavingsPlan, 'rhythm' | 'start_date' | 'end_date'>, until: string): string[] {
  const end = p.end_date && p.end_date < until ? p.end_date : until, out: string[] = []
  for (let n = 0; n < 5000; n++) { const d = nth(p, n); if (d > end) break; out.push(d) }
  return out
}
export function nextDue(p: Pick<SavingsPlan, 'rhythm' | 'start_date' | 'end_date'>, after: string): string | null {
  for (let n = 0; n < 5000; n++) { const d = nth(p, n); if (d > after) return p.end_date && d > p.end_date ? null : d }
  return null
}
/** Fällige Termine, die weder gebucht noch ausgelassen sind. Verpasste bleiben stehen. */
export function openDates(p: SavingsPlan, runs: readonly PlanRun[], today: string): string[] {
  if (!p.active) return []
  const done = new Set(runs.filter(r => r.plan_id === p.id).map(r => r.due_date))
  return dueDates(p, today).filter(d => !done.has(d))
}

export interface Proposal {
  due: string
  /** Handelstag der Ausführung */
  day: string
  price: number; currency: string; rate: number
  quantity: Dec
}
export type ProposalResult = Proposal | { due: string; wait: 'day' | 'price' | 'rate' }
export const ready = (p: ProposalResult): p is Proposal => 'day' in p
/**
 * Erster Handelstag am oder nach dem Termin, erkannt an einem tatsächlichen Kurs. So braucht es keinen
 * Feiertagskalender. Die Gebühr steckt in der Sparrate: Stück = (Rate − Gebühr) / Kurs in EUR, sechs Nachkommastellen.
 */
export function propose(p: Pick<SavingsPlan, 'amount' | 'fee'>, due: string, history: { currency: string; closes: Series } | undefined, quote: Quote | null | undefined, fx: FxTable, today: string): ProposalResult {
  const live = quote && !quote.stale && quote.asOf.slice(0, 10) >= due ? { day: quote.asOf.slice(0, 10), price: quote.price, currency: quote.currency } : null
  const close = history?.closes.find(c => c[0] >= due && c[0] <= today)
  let hit = close ? { day: close[0], price: close[1], currency: history!.currency } : live
  if (hit && live && hit.day === live.day) hit = live
  if (!hit) return { due, wait: history || quote ? 'day' : 'price' }
  if (Date.parse(hit.day) - Date.parse(due) > 10 * DAY) return { due, wait: 'price' } // Lücke in den Kursen, nicht raten
  const rate = fxAt(fx, hit.currency, hit.day)
  if (!rate) return { due, wait: 'rate' }
  const quantity = dec(p.amount).sub(dec(p.fee)).mul(rate).div(hit.price).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
  return { due, ...hit, rate, quantity }
}
/** Schon gebuchter Kauf, der zu diesem Termin passt, etwa aus einem CSV-Import */
export function matchingBuy(p: SavingsPlan, day: string, transactions: readonly Transaction[], runs: readonly PlanRun[]): Transaction | null {
  const used = new Set(runs.map(r => r.transaction_id))
  return transactions.find(t => t.kind === 'buy' && t.security_id === p.security_id && t.depot_id === p.depot_id && !used.has(t.id) &&
    Math.abs(Date.parse(t.trade_date) - Date.parse(day)) <= 5 * DAY && eurValue(t).sub(dec(p.amount)).abs().lte(dec(p.amount).mul(0.1))) ?? null
}
