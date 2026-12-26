/** Sicherung/Wiederherstellung und das gemeinsame Importformat (auch für Altdaten). */
import { sortTx } from './ledger'
import type { Security, SecurityDraft, Transaction, TransactionDraft } from './types'

/** Importe sind wiederholbar: `import_ref` ist je Konto eindeutig, bekannte Buchungen werden übersprungen. */
export type ImportTransaction = Omit<TransactionDraft, 'id' | 'import_ref'> & { symbol: string; import_ref: string }
export interface ImportPayload { securities: SecurityDraft[]; transactions: ImportTransaction[] }
export interface ImportResult { securities: number; transactions: number; skipped: number }

export interface Backup extends ImportPayload { format: 'stockwatch-backup'; version: 4; exported: string }

export function makeBackup(securities: Security[], transactions: Transaction[], now: string): Backup {
  const symbol = new Map(securities.map(s => [s.id, s.symbol]))
  return {
    format: 'stockwatch-backup', version: 4, exported: now,
    securities: securities.map(({ symbol, name, currency, exchange, watched, sell_target, buy_target, note }) => ({ symbol, name, currency, exchange, watched, sell_target, buy_target, note })),
    transactions: sortTx(transactions).map(t => ({
      symbol: symbol.get(t.security_id)!, import_ref: t.import_ref ?? `tx:${t.id}`, kind: t.kind, trade_date: t.trade_date, trade_time: t.trade_time,
      quantity: t.quantity, price: t.price, amount: t.amount, ratio: t.ratio, currency: t.currency, fx_rate: t.fx_rate, fee: t.fee, tax: t.tax, note: t.note,
    })),
  }
}

const isNum = (v: unknown) => typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)
export function readBackup(raw: unknown): Backup {
  const b = raw as Backup
  if (b?.format !== 'stockwatch-backup') throw new Error('Das ist keine StockWatch-Sicherung.')
  if (b.version !== 4) throw new Error(`Die Sicherung hat Version ${b.version}; unterstützt wird Version 4.`)
  if (!Array.isArray(b.securities) || !Array.isArray(b.transactions)) throw new Error('Die Sicherung ist unvollständig.')
  const symbols = new Set(b.securities.map(s => s.symbol))
  b.transactions.forEach((t, i) => {
    const bad = (why: string) => { throw new Error(`Buchung ${i + 1} (${t?.symbol ?? '?'}): ${why}`) }
    if (!symbols.has(t.symbol)) bad('Wertpapier fehlt in der Datei.')
    if (!t.import_ref) bad('Kennung fehlt.')
    if (!/^\d{4}-\d\d-\d\d$/.test(t.trade_date)) bad('Datum ungültig.')
    if (!isNum(t.fx_rate) || Number(t.fx_rate) <= 0) bad('Umrechnungskurs ungültig.')
    const need = { buy: ['quantity', 'price'], sell: ['quantity', 'price'], dividend: ['amount'], split: ['ratio'] }[t.kind]
    if (!need) bad('Art unbekannt.')
    for (const k of need as ('quantity' | 'price' | 'amount' | 'ratio')[]) if (!isNum(t[k])) bad(`Feld „${k}“ ungültig.`)
  })
  return b
}
