/**
 * Verrechnungskonto je Depot, immer in EUR.
 *  - Es gilt ab `cash_since`. Buchungen davor berühren es nicht, der Anfangsbestand ist eine Einzahlung an diesem Tag.
 *  - Käufe, Verkäufe und Dividenden wirken automatisch, nach Gebühren und Steuern.
 *  - Der Kontostand darf negativ sein. Er wird dann gezeigt, verhindert aber nichts.
 */
import { compareTx, dec, eurValue, type Dec } from './ledger'
import type { CashEntry, CashKind, DepotInfo, Transaction } from './types'

/** Depots, Kontobewegungen und die gewählte Ansicht (`null` = alle Depots) */
export interface Book { depots: readonly DepotInfo[]; cash: readonly CashEntry[]; depot: string | null }
export const NO_BOOK: Book = { depots: [], cash: [], depot: null }

export const cashOn = (d: Pick<DepotInfo, 'cash_since'> | undefined, date: string) => !!d?.cash_since && date >= d.cash_since
/** Wirkung einer Buchung auf das Konto */
export function txCash(t: Transaction): Dec {
  return t.kind === 'buy' ? eurValue(t).neg() : t.kind === 'sell' || t.kind === 'dividend' ? eurValue(t).sub(dec(t.tax)) : dec(0)
}
export function entryCash(e: Pick<CashEntry, 'kind' | 'amount' | 'tax'>): Dec {
  return e.kind === 'deposit' ? dec(e.amount) : e.kind === 'interest' ? dec(e.amount).sub(dec(e.tax)) : dec(e.amount).neg()
}

export interface CashLine { id: string; date: string; amount: Dec; balance: Dec; entry: CashEntry | null; tx: Transaction | null }
const RANK: Record<CashKind, number> = { deposit: 0, interest: 1, fee: 3, withdrawal: 4 } // Buchungen liegen dazwischen
/** Kontoauszug eines Depots, älteste Bewegung zuerst */
export function cashLines(depot: DepotInfo, transactions: readonly Transaction[], entries: readonly CashEntry[]): CashLine[] {
  type Raw = Omit<CashLine, 'balance'> & { rank: number }
  const rows: Raw[] = [
    ...entries.filter(e => e.depot_id === depot.id && cashOn(depot, e.entry_date)).map((entry): Raw => ({ id: entry.id, date: entry.entry_date, amount: entryCash(entry), entry, tx: null, rank: RANK[entry.kind] })),
    ...transactions.filter(t => t.depot_id === depot.id && cashOn(depot, t.trade_date)).map((tx): Raw => ({ id: tx.id, date: tx.trade_date, amount: txCash(tx), entry: null, tx, rank: 2 })).filter(r => !r.amount.isZero()),
  ]
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.rank - b.rank || (a.tx && b.tx ? compareTx(a.tx, b.tx) : a.entry && b.entry && a.entry.created_at < b.entry.created_at ? -1 : 1)))
  let balance = dec(0)
  return rows.map(({ rank: _r, ...r }) => ({ ...r, balance: (balance = balance.add(r.amount)) }))
}

export interface CashSummary {
  /** mindestens ein Konto in dieser Ansicht eingeschaltet */
  on: boolean
  balance: Dec
  /** Zinsen vor Steuern, wie bei Dividenden */
  interest: Dec
  fees: Dec
  byDepot: Map<string, Dec>
}
export function cashSummary(transactions: readonly Transaction[], book: Book): CashSummary {
  const own = book.depots.filter(d => d.cash_since && (book.depot === null || d.id === book.depot)), byDepot = new Map<string, Dec>()
  let interest = dec(0), fees = dec(0)
  for (const d of own) {
    const lines = cashLines(d, transactions, book.cash)
    byDepot.set(d.id, lines.at(-1)?.balance ?? dec(0))
    for (const { entry: e } of lines) { if (e?.kind === 'interest') interest = interest.add(dec(e.amount)); if (e?.kind === 'fee') fees = fees.add(dec(e.amount)) }
  }
  return { on: own.length > 0, balance: [...byDepot.values()].reduce((s, x) => s.add(x), dec(0)), interest, fees, byDepot }
}
