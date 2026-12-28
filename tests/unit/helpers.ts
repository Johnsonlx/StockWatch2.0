import type { DepotData } from '../../src/core/transfer'
import type { DepotInfo, History, Quote, Security, Transaction } from '../../src/core/types'
let n = 0
export function tx(p: Partial<Transaction> & Pick<Transaction, 'kind' | 'trade_date'>): Transaction {
  const id = p.id ?? `t${String(++n).padStart(5, '0')}`
  return { id, security_id: 's1', depot_id: 'd1', to_depot_id: null, trade_time: null, quantity: null, price: null, amount: null, ratio: null, currency: 'EUR', fx_rate: '1', fee: '0', tax: '0', note: '', import_ref: null, created_at: `2026-01-01T00:00:00.${String(n).padStart(6, '0')}Z`, updated_at: '', ...p }
}
const s = String
export const buy = (d: string, q: number | string, p: number | string, o: Partial<Transaction> = {}) => tx({ kind: 'buy', trade_date: d, quantity: s(q), price: s(p), ...o })
export const sell = (d: string, q: number | string, p: number | string, o: Partial<Transaction> = {}) => tx({ kind: 'sell', trade_date: d, quantity: s(q), price: s(p), ...o })
export const move = (d: string, q: number | string, from: string, to: string, o: Partial<Transaction> = {}) => tx({ kind: 'transfer', trade_date: d, quantity: s(q), depot_id: from, to_depot_id: to, ...o })
export const split = (d: string, r: number | string) => tx({ kind: 'split', trade_date: d, ratio: s(r) })
export const div = (d: string, a: number, o: Partial<Transaction> = {}) => tx({ kind: 'dividend', trade_date: d, amount: s(a), ...o })
export const sec = (o: Partial<Security> = {}): Security => ({ id: 's1', symbol: 'AAA.DE', name: 'AAA', currency: 'EUR', exchange: 'XETRA', watched: false, sell_target: null, buy_target: null, note: '', sector: null, country: null, asset_class: null, target_weight: null, tax_class: null, created_at: '', updated_at: '', ...o })
export const quote = (o: Partial<Quote> = {}): Quote => ({ symbol: 'AAA.DE', name: 'AAA', exchange: 'XETRA', currency: 'EUR', price: 100, previousClose: 100, asOf: '2026-01-10T16:00:00Z', source: 'Test', stale: false, ...o })
export const hist = (closes: [string, number][], o: Partial<History> = {}): History => ({ symbol: 'AAA.DE', currency: 'EUR', closes, splits: [], ...o })
export const main: DepotInfo = { id: 'd1', name: 'Hauptdepot', is_main: true, archived: false, cash_since: null, import_ref: null, created_at: '' }
/** vollständiger Datenbestand mit einem Depot */
export const data = (securities: Security[], transactions: Transaction[], o: Partial<DepotData> = {}): DepotData => ({ securities, transactions, depots: [main], cash: [], plans: [], runs: [], ...o })
