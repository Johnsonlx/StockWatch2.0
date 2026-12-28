/**
 * Buchungsjournal -> Bestand, offene Kauflots und abgeschlossene Verkäufe.
 *
 * Verfahren (verbindlich, siehe docs/BERECHNUNG.md):
 *  - FIFO: Verkäufe verbrauchen die ältesten Stücke zuerst, und zwar je Depot.
 *  - Ein Depotübertrag verschiebt die ältesten Stücke mit Kaufdatum und Einstand. Er ist kein Verkauf.
 *  - Ein Split gilt für die Stücke in allen Depots.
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
  depotId: string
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
  depotId: string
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
/** Depotübertrag mit den mitgenommenen Kauflots */
export interface Move { txId: string; date: string; from: string; to: string; quantity: Dec; cost: Dec; uses: LotUse[] }
export interface Income { txId: string; securityId: string; depotId: string; date: string; gross: Dec; net: Dec }
export interface Ledger {
  quantity: Dec
  cost: Dec
  lots: Lot[]
  trades: ClosedTrade[]
  income: Income[]
  moves: Move[]
  realized: Dec
  dividends: Dec
  fees: Dec
  taxes: Dec
}

export class OversoldError extends Error {
  constructor(public tx: Pick<Transaction, 'id' | 'trade_date'>, public available: Dec, public wanted: Dec) {
    super(`Am ${tx.trade_date} werden ${wanted} Stück verkauft oder übertragen, vorhanden waren nur ${available}.`)
    this.name = 'OversoldError'
  }
}

const ORDER: Record<Kind, number> = { split: 0, buy: 1, transfer: 2, sell: 3, dividend: 4 }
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
  if (t.kind === 'split' || t.kind === 'transfer') return ZERO
  const gross = t.kind === 'dividend' ? dec(t.amount) : dec(t.quantity).mul(dec(t.price))
  const eur = gross.div(dec(t.fx_rate))
  return t.kind === 'buy' ? eur.add(dec(t.fee)) : eur.sub(dec(t.fee))
}

/** Buchung mit Geldbetrag, also kein Split und kein Übertrag */
export const hasMoney = (t: Pick<Transaction, 'kind'>) => t.kind !== 'split' && t.kind !== 'transfer'
/** Betrifft die Buchung dieses Depot? `null` steht für alle Depots zusammen. */
export const inDepot = (t: Pick<Transaction, 'kind' | 'depot_id' | 'to_depot_id'>, depot: string | null) =>
  depot === null || t.kind === 'split' || t.depot_id === depot || (t.kind === 'transfer' && t.to_depot_id === depot)
/** Änderung des Bestands ohne Splits; ein Übertrag ändert den Bestand über alle Depots nicht. */
export function change(t: Transaction, depot: string | null): Dec {
  if (t.kind === 'transfer') return depot === null ? ZERO : t.depot_id === depot ? dec(t.quantity).neg() : t.to_depot_id === depot ? dec(t.quantity) : ZERO
  if (!inDepot(t, depot)) return ZERO
  return t.kind === 'buy' ? dec(t.quantity) : t.kind === 'sell' ? dec(t.quantity).neg() : ZERO
}

/**
 * Journal einer Aktie. Gerechnet wird immer über alle Depots, weil Überträge Stücke von einem ins andere bringen;
 * `depot` wählt danach aus, was gezeigt wird.
 */
export function buildLedger(transactions: readonly Transaction[], depot: string | null = null): Ledger {
  let lots: (Lot & { seq: number })[] = [], seq = 0
  const trades: ClosedTrade[] = []
  const income: Income[] = []
  const moves: Move[] = []
  let fees = ZERO, taxes = ZERO

  /** nimmt die ältesten Stücke eines Depots heraus */
  const consume = (t: Transaction) => {
    const wanted = dec(t.quantity), available = lots.reduce((s, l) => (l.depotId === t.depot_id ? s.add(l.quantity) : s), ZERO)
    if (wanted.gt(available)) throw new OversoldError(t, available, wanted)
    let open = wanted, cost = ZERO
    const taken: typeof lots = [], rest: typeof lots = []
    for (const l of lots) {
      if (open.isZero() || l.depotId !== t.depot_id) { rest.push(l); continue }
      const take = Decimal.min(open, l.quantity)
      // Letztes Stück eines Lots nimmt den kompletten Restwert mit: keine Rundungsreste.
      const part = take.eq(l.quantity) ? l.cost : l.cost.mul(take).div(l.quantity)
      taken.push({ ...l, quantity: take, cost: part })
      cost = cost.add(part)
      open = open.sub(take)
      if (take.lt(l.quantity)) rest.push({ ...l, quantity: l.quantity.sub(take), cost: l.cost.sub(part) })
    }
    lots = rest
    return { wanted, cost, taken, uses: taken.map((l): LotUse => ({ buyTxId: l.txId, buyDate: l.date, quantity: l.quantity, cost: l.cost })) }
  }
  for (const t of sortTx(transactions)) {
    if (depot === null || t.depot_id === depot) { fees = fees.add(dec(t.fee)); taxes = taxes.add(dec(t.tax)) }
    if (t.kind === 'split') {
      const r = dec(t.ratio)
      lots = lots.map(l => ({ ...l, quantity: l.quantity.mul(r), boughtQuantity: l.boughtQuantity.mul(r), price: l.price.div(r) }))
    } else if (t.kind === 'buy') {
      const q = dec(t.quantity)
      lots.push({ txId: t.id, depotId: t.depot_id, seq: seq++, date: t.trade_date, quantity: q, boughtQuantity: q, cost: eurValue(t), price: dec(t.price), currency: t.currency })
    } else if (t.kind === 'dividend') {
      income.push({ txId: t.id, securityId: t.security_id, depotId: t.depot_id, date: t.trade_date, gross: eurValue(t), net: eurValue(t).sub(dec(t.tax)) })
    } else if (t.kind === 'transfer') {
      const { wanted, cost, taken, uses } = consume(t)
      // Im neuen Depot reihen sich die Stücke nach ihrem Kaufdatum ein. Ein geteiltes Lot, das zurückkommt, wird wieder eins.
      for (const l of taken) {
        const same = lots.find(x => x.depotId === t.to_depot_id && x.seq === l.seq)
        if (same) { same.quantity = same.quantity.add(l.quantity); same.cost = same.cost.add(l.cost) } else lots.push({ ...l, depotId: t.to_depot_id! })
      }
      lots.sort((a, b) => cmp(a.date, b.date) || a.seq - b.seq)
      moves.push({ txId: t.id, date: t.trade_date, from: t.depot_id, to: t.to_depot_id!, quantity: wanted, cost, uses })
    } else {
      const { wanted, cost, uses } = consume(t)
      const proceeds = eurValue(t), profit = proceeds.sub(cost), dayWeight = uses.reduce((s, u) => s.add(u.quantity.mul(daysBetween(u.buyDate, t.trade_date))), ZERO)
      trades.push({
        txId: t.id, securityId: t.security_id, depotId: t.depot_id, date: t.trade_date, quantity: wanted, price: dec(t.price), currency: t.currency,
        proceeds, cost, profit, roi: cost.gt(0) ? profit.div(cost).mul(100) : null,
        holdingDays: Math.round(dayWeight.div(wanted).toNumber()), uses,
      })
    }
  }
  const sum = (xs: Dec[]) => xs.reduce((s, x) => s.add(x), ZERO), mine = <T extends { depotId: string }>(xs: T[]) => (depot === null ? xs : xs.filter(x => x.depotId === depot))
  const l = mine(lots).map(({ seq: _seq, ...x }): Lot => x), tr = mine(trades), inc = mine(income)
  return {
    lots: l, trades: tr, income: inc, fees, taxes, moves: depot === null ? moves : moves.filter(m => m.from === depot || m.to === depot),
    quantity: sum(l.map(x => x.quantity)),
    cost: sum(l.map(x => x.cost)),
    realized: sum(tr.map(x => x.profit)),
    dividends: sum(inc.map(x => x.gross)),
  }
}

export interface Sellable {
  /** Bestand zum Zeitpunkt des Verkaufs */
  held: Dec
  /** davon verkaufbar, ohne dass einem später gebuchten Verkauf Stücke fehlen */
  max: Dec
  /** Tag des späteren Verkaufs, der begrenzt; null, wenn keiner begrenzt */
  limit: string | null
}
/**
 * Wie viele Stücke ein Verkauf oder Übertrag an dieser Stelle im Journal höchstens umfassen darf. Bei Nachträgen
 * zählen die späteren Abgänge mit: Was dort schon verkauft oder übertragen ist, steht vorher nicht mehr zur Verfügung.
 */
export function sellable(others: readonly Transaction[], at: Sortable, depot: string | null = null): Sellable {
  let quantity = ZERO, factor = new D(1), held: Dec | null = null, max = ZERO, limit: string | null = null
  for (const t of sortTx(others)) {
    if (held === null && compareTx(at, t) < 0) max = held = quantity
    if (t.kind === 'split') { quantity = quantity.mul(dec(t.ratio)); if (held) factor = factor.mul(dec(t.ratio)); continue }
    const by = change(t, depot)
    quantity = quantity.add(by)
    // Rest nach diesem Abgang, zurückgerechnet auf den Split-Stand am Verkaufstag
    if (by.lt(0) && held) { const rest = quantity.div(factor).toDecimalPlaces(10, Decimal.ROUND_DOWN); if (rest.lt(max)) { max = rest; limit = t.trade_date } }
  }
  if (held === null) max = held = quantity
  return { held, max: Decimal.max(max, 0), limit }
}

/** Bereits gebuchte Verkäufe, deren Ergebnis sich zwischen zwei Ständen des Journals ändert. */
export function changedTrades(before: Ledger, after: Ledger): { txId: string; date: string; before: Dec; after: Dec }[] {
  return after.trades.flatMap(t => {
    const old = before.trades.find(x => x.txId === t.txId)
    return old && old.profit.sub(t.profit).abs().gte('0.005') ? [{ txId: t.txId, date: t.date, before: old.profit, after: t.profit }] : []
  })
}

/** Folgen einer Löschung: geänderte Ergebnisse anderer Verkäufe, das entfallende eigene Ergebnis oder der Grund, warum sie nicht geht. */
export function deletePreview(transactions: readonly Transaction[], id: string): { changes: ReturnType<typeof changedTrades>; removed: Dec | null; quantity: Dec | null; problem: OversoldError | null } {
  const before = buildLedger(transactions), removed = before.trades.find(t => t.txId === id)?.profit ?? null
  try {
    const after = buildLedger(transactions.filter(t => t.id !== id))
    return { changes: changedTrades(before, after), removed, quantity: after.quantity, problem: null }
  } catch (e) { if (e instanceof OversoldError) return { changes: [], removed, quantity: null, problem: e }; throw e }
}
