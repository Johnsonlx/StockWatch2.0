/**
 * Orientierung zum Sparer-Pauschbetrag. Keine Steuerberechnung: Teilfreistellung bei Fonds, Verlusttöpfe,
 * Vorabpauschale, Quellensteuer und Freistellungsaufträge anderer Banken kennt StockWatch nicht.
 */
import { dec, type ClosedTrade, type Dec, type Income } from './ledger'
import type { CashEntry, TaxYear } from './types'

/** Gesetzlicher Betrag je Person: bis 2022 801 €, seit 2023 1.000 € (§ 20 Abs. 9 EStG). */
export const legalAllowance = (year: number) => (year >= 2023 ? 1000 : 801)
export const emptyYear = (year: number): TaxYear => ({ year, allowance: String(legalAllowance(year)), external: '0', bank_used: null, note: '' })

export interface TaxOverview {
  gains: Dec; losses: Dec
  /** Verkaufsgewinne minus Verkaufsverluste, mindestens 0 */
  sales: Dec
  /** nicht mit Verkaufsgewinnen verrechneter Verlust; mindert Dividenden und andere Erträge hier bewusst nicht */
  openLoss: Dec
  dividends: Dec; external: Dec
  /** Zinsen auf Verrechnungskonten, vor Steuern */
  interest: Dec
  income: Dec
  allowance: Dec; used: Dec; left: Dec; over: Dec
  /** Auslastung in %, null ohne Freibetrag */
  pct: number | null
  bankUsed: Dec | null; bankLeft: Dec | null
}
const sum = (xs: Dec[]) => xs.reduce<Dec>((s, x) => s.add(x), dec(0))
const pos = (x: Dec) => (x.gt(0) ? x : dec(0))

export function taxOverview(trades: ClosedTrade[], income: Income[], y: TaxYear, cash: readonly CashEntry[] = []): TaxOverview {
  const own = trades.filter(t => t.date.startsWith(String(y.year)))
  const gains = sum(own.filter(t => t.profit.gt(0)).map(t => t.profit)), losses = sum(own.filter(t => t.profit.lt(0)).map(t => t.profit)).abs()
  const sales = pos(gains.sub(losses)), openLoss = pos(losses.sub(gains))
  const dividends = sum(income.filter(i => i.date.startsWith(String(y.year))).map(i => i.gross)), external = dec(y.external)
  const interest = sum(cash.filter(e => e.kind === 'interest' && e.entry_date.startsWith(String(y.year))).map(e => dec(e.amount)))
  const total = sales.add(dividends).add(external).add(interest), allowance = dec(y.allowance)
  const used = total.gt(allowance) ? allowance : pos(total)
  const bankUsed = y.bank_used == null ? null : dec(y.bank_used)
  return {
    gains, losses, sales, openLoss, dividends, external, interest, income: total, allowance, used, left: allowance.sub(used), over: pos(total.sub(allowance)),
    pct: allowance.gt(0) ? total.div(allowance).mul(100).toNumber() : null, bankUsed, bankLeft: bankUsed ? pos(allowance.sub(bankUsed)) : null,
  }
}
