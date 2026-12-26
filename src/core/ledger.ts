/**
 * Buchungsjournal -> Bestand, offene Kauflots und abgeschlossene Verkäufe.
 *
 * Verfahren (verbindlich, siehe docs/BERECHNUNG.md):
 *  - FIFO: Verkäufe verbrauchen die ältesten Stücke zuerst.
 *  - Kontowährung EUR. Jede Buchung trägt den Umrechnungskurs ihres eigenen Tages.
 *  - Kaufgebühren erhöhen den Einstand, Verkaufsgebühren mindern den Erlös.
 *  - Steuern werden getrennt ausgewiesen und verändern den Gewinn nicht.
 *  - Es wird nichts zwischengespeichert: Alle Werte entstehen bei jedem Aufruf aus den Buchungen.
 */
import Decimal from 'decimal.js'
import type { Kind, Transaction } from './types'

export const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP })
export type Dec = Decimal
export const dec = (v: Decimal.Value | null | undefined): Dec => new D(v ?? 0)
const ZERO = new D(0)

export interface Lot {
  txId: string
  date: string
  quantity: Dec
  /** ursprünglich gekaufte Stücke, auf den heutigen Split-Stand umgerechnet */
  boughtQuantity: Dec
  /** Einstand des Restbestands in EUR inkl. anteiliger Gebühren */
  cost: Dec
  price: Dec
  currency: string
}
export interface LotUse {
  buyTxId: string
  buyDate: string
  quantity: Dec
  cost: Dec
}
export interface ClosedTrade {
  txId: string
  securityId: string
  date: string
  quantity: Dec
  price: Dec
  currency: string
  proceeds: Dec
  cost: Dec
  profit: Dec
  /** Rendite auf den Einstand in %, null wenn der Einstand 0 ist */
  roi: Dec | null
  /** nach Stückzahl gewichtete Haltedauer in Tagen */
  holdingDays: number
  uses: LotUse[]
}
export interface Income { txId: string; securityId: string; date: string; gross: Dec; net: Dec }
export interface Ledger {
  quantity: Dec
  cost: Dec
  lots: Lot[]
  trades: ClosedTrade[]
  income: Income[]
  realized: Dec
  dividends: Dec
  fees: Dec
  taxes: Dec
}

export class OversoldError extends Error {
  constructor(public tx: Pick<Transaction, 'id' | 'trade_date'>, public available: Dec, public wanted: Dec) {
    super(`Verkauf am ${tx.trade_date}: ${wanted} Stück, vorhanden waren nur ${available}.`)
    this.name = 'OversoldError'
  }
}

const ORDER: Record<Kind, number> = { split: 0, buy: 1, sell: 2, dividend: 3 }
type Sortable = Pick<Transaction, 'id' | 'kind' | 'trade_date' | 'trade_time' | 'created_at'>
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Buchungsreihenfolge. Muss mit public.check_holdings() in der Datenbank übereinstimmen. */
export function compareTx(a: Sortable, b: Sortable): number {
  return cmp(a.trade_date, b.trade_date) || ORDER[a.kind] - ORDER[b.kind] ||
    cmp(a.trade_time ?? '', b.trade_time ?? '') || cmp(a.created_at, b.created_at) || cmp(a.id, b.id)
}
export const sortTx = <T extends Sortable>(txs: readonly T[]): T[] => [...txs].sort(compareTx)

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** EUR-Wert der Buchung: Kauf = Kosten inkl. Gebühr, Verkauf = Erlös nach Gebühr, Dividende = brutto minus Gebühr. */
export function eurValue(t: Transaction): Dec {
  if (t.kind === 'split') return ZERO
  const gross = t.kind === 'dividend' ? dec(t.amount) : dec(t.quantity).mul(dec(t.price))
  const eur = gross.div(dec(t.fx_rate))
  return t.kind === 'buy' ? eur.add(dec(t.fee)) : eur.sub(dec(t.fee))
}

export function buildLedger(transactions: readonly Transaction[]): Ledger {
  let lots: Lot[] = []
  const trades: ClosedTrade[] = []
  const income: Income[] = []
  let fees = ZERO, taxes = ZERO

  for (const t of sortTx(transactions)) {
    fees = fees.add(dec(t.fee))
    taxes = taxes.add(dec(t.tax))
    if (t.kind === 'split') {
      const r = dec(t.ratio)
      lots = lots.map(l => ({ ...l, quantity: l.quantity.mul(r), boughtQuantity: l.boughtQuantity.mul(r), price: l.price.div(r) }))
    } else if (t.kind === 'buy') {
      const q = dec(t.quantity)
      lots.push({ txId: t.id, date: t.trade_date, quantity: q, boughtQuantity: q, cost: eurValue(t), price: dec(t.price), currency: t.currency })
    } else if (t.kind === 'dividend') {
      income.push({ txId: t.id, securityId: t.security_id, date: t.trade_date, gross: eurValue(t), net: eurValue(t).sub(dec(t.tax)) })
    } else {
      const wanted = dec(t.quantity)
      const available = lots.reduce((s, l) => s.add(l.quantity), ZERO)
      if (wanted.gt(available)) throw new OversoldError(t, available, wanted)
      let open = wanted, cost = ZERO, dayWeight = ZERO
      const uses: LotUse[] = []
      const rest: Lot[] = []
      for (const l of lots) {
        if (open.isZero()) { rest.push(l); continue }
        const take = Decimal.min(open, l.quantity)
        // Letztes Stück eines Lots nimmt den kompletten Restwert mit: keine Rundungsreste.
        const part = take.eq(l.quantity) ? l.cost : l.cost.mul(take).div(l.quantity)
        uses.push({ buyTxId: l.txId, buyDate: l.date, quantity: take, cost: part })
        cost = cost.add(part)
        dayWeight = dayWeight.add(take.mul(daysBetween(l.date, t.trade_date)))
        open = open.sub(take)
        if (take.lt(l.quantity)) rest.push({ ...l, quantity: l.quantity.sub(take), cost: l.cost.sub(part) })
      }
      lots = rest
      const proceeds = eurValue(t)
      const profit = proceeds.sub(cost)
      trades.push({
        txId: t.id, securityId: t.security_id, date: t.trade_date, quantity: wanted, price: dec(t.price), currency: t.currency,
        proceeds, cost, profit, roi: cost.gt(0) ? profit.div(cost).mul(100) : null,
        holdingDays: Math.round(dayWeight.div(wanted).toNumber()), uses,
      })
    }
  }
  const sum = (xs: Dec[]) => xs.reduce((s, x) => s.add(x), ZERO)
  return {
    lots, trades, income, fees, taxes,
    quantity: sum(lots.map(l => l.quantity)),
    cost: sum(lots.map(l => l.cost)),
    realized: sum(trades.map(t => t.profit)),
    dividends: sum(income.map(i => i.gross)),
  }
}
