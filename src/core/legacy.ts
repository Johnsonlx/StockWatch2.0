/**
 * Übernahme aus StockWatch 1-3.
 * Quellen: JSON-Export (nur Portfolio), Komplettsicherung aus tools/altdaten-sichern.html
 * (sw_p + sw_trades + sw_wl) oder die alten Supabase-Tabellen sw_portfolio / sw_userdata.
 *
 * Regeln:
 *  - Gespeicherte Ergebnisse (realizedPL, avgBuyPrice) werden NICHT übernommen, sondern nur zum Vergleich gezeigt.
 *  - Bei vollständig verkauften Positionen hat das Altsystem die Käufe gelöscht. Der Kauf wird aus dem
 *    protokollierten Einstand zum Verkaufstag rekonstruiert und als rekonstruiert gekennzeichnet.
 *  - Fehlende Währungskurse werden nie durch 1:1 ersetzt.
 */
import { buildLedger, dec, OversoldError, type Dec } from './ledger'
import type { ImportPayload, ImportTransaction } from './transfer'
import type { FxTable, Transaction } from './types'
import { fxAt } from './valuation'

interface OldBuy { id?: string; buyPrice?: number | string; shares?: number | string; buyDate?: string; buyTime?: string }
interface OldSale { id?: string; shares?: number | string; sellPrice?: number | string; sellDate?: string; sellTime?: string; avgBuyPrice?: number | string; realizedPL?: number }
interface OldStock extends OldBuy { symbol?: string; name?: string; currency?: string; targetPrice?: number; target_price?: number; purchases?: OldBuy[] | { buys?: OldBuy[]; sales?: OldSale[] }; sales?: OldSale[] }
interface OldLog { id?: string; type?: string; symbol?: string; name?: string; currency?: string; shares?: number | string; price?: number | string; avgBuyPrice?: number | string; date?: string; time?: string; realizedPL?: number | string }
interface OldWatch { sym?: string; name?: string; currency?: string }

export interface LegacyDump { portfolio: OldStock[]; trades: OldLog[]; watchlist: OldWatch[]; tradesIncluded: boolean }

const list = <T>(v: unknown): T[] => {
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return [] } }
  return Array.isArray(v) ? (v as T[]) : []
}
export function readLegacy(raw: unknown): LegacyDump {
  const r = raw as Record<string, unknown>
  if (Array.isArray(raw)) return { portfolio: raw as OldStock[], trades: [], watchlist: [], tradesIncluded: false }
  if (r && ('sw_p' in r || 'sw_trades' in r || 'sw_wl' in r))
    return { portfolio: list(r.sw_p), trades: list(r.sw_trades), watchlist: list(r.sw_wl), tradesIncluded: 'sw_trades' in r }
  if (r && Array.isArray(r.portfolio)) return { portfolio: r.portfolio as OldStock[], trades: [], watchlist: [], tradesIncluded: false }
  throw new Error('Unbekanntes Format: weder StockWatch-Export noch Komplettsicherung.')
}
/** Zeilen der alten Cloud-Tabellen */
export function readLegacyCloud(rows: Record<string, unknown>[], user: Record<string, unknown> | null): LegacyDump {
  return { portfolio: rows as OldStock[], trades: list(user?.trade_log), watchlist: list(user?.watchlist), tradesIncluded: !!user }
}

type RawTx = Omit<ImportTransaction, 'currency' | 'fx_rate' | 'trade_date'> & { trade_date: string | null }
export interface LegacySymbol {
  symbol: string
  name: string
  /** Währung laut Altsystem; leer, wenn dort keine stand */
  currency: string
  /** Preise lagen in Pence o. ä. vor und wurden durch 100 geteilt */
  minor: boolean
  sellTarget: string | null
  watched: boolean
  raw: RawTx[]
  reconstructed: number
  undated: number
  oldQuantity: Dec
  oldRealized: Dec
  problems: string[]
}

const SUFFIX: Record<string, string> = { DE: 'EUR', F: 'EUR', SG: 'EUR', MU: 'EUR', BE: 'EUR', DU: 'EUR', HM: 'EUR', PA: 'EUR', AS: 'EUR', MI: 'EUR', MC: 'EUR', BR: 'EUR', VI: 'EUR', HE: 'EUR', LS: 'EUR', IR: 'EUR', SW: 'CHF', L: 'GBP', CO: 'DKK', ST: 'SEK', OL: 'NOK', TO: 'CAD', V: 'CAD', AX: 'AUD', HK: 'HKD', T: 'JPY' }
function currencyOf(raw: string | undefined, symbol: string): { currency: string; minor: boolean } {
  const c = (raw ?? '').trim()
  if (c === 'GBp' || c === 'GBX') return { currency: 'GBP', minor: true }
  if (c === '€') return { currency: 'EUR', minor: false }
  if (/^[A-Z]{3}$/.test(c)) return { currency: c, minor: false }
  const [, suffix] = symbol.split('.')
  if (!suffix) return { currency: 'USD', minor: false }
  return { currency: SUFFIX[suffix] ?? '', minor: suffix === 'L' }
}
const clean = (v: unknown): string | null => {
  const n = typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? dec(String(v).trim()).toFixed() : null
}
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)
const time = (v: unknown) => (typeof v === 'string' && /^\d\d:\d\d/.test(v) ? v.slice(0, 5) : null)

export function analyseLegacy(dump: LegacyDump): LegacySymbol[] {
  const map = new Map<string, LegacySymbol>()
  const get = (symbolRaw: string | undefined, name?: string, currency?: string) => {
    const symbol = (symbolRaw ?? '').trim().toUpperCase()
    if (!symbol) return null
    let s = map.get(symbol)
    if (!s) {
      s = { symbol, name: name || symbol, ...currencyOf(currency, symbol), sellTarget: null, watched: false, raw: [], reconstructed: 0, undated: 0, oldQuantity: dec(0), oldRealized: dec(0), problems: [] }
      map.set(symbol, s)
    } else if (s.name === s.symbol && name) s.name = name
    return s
  }
  const add = (s: LegacySymbol, kind: 'buy' | 'sell', ref: string, q: unknown, p: unknown, date: unknown, t: unknown, note = '') => {
    const quantity = clean(q), price = clean(p)
    if (!quantity || !price) { s.problems.push(`${kind === 'buy' ? 'Kauf' : 'Verkauf'} ohne gültige Stückzahl oder Kurs (${String(q)} × ${String(p)}).`); return }
    const d = isDate(date) ? date : null
    if (!d) s.undated++
    s.raw.push({
      symbol: s.symbol, import_ref: `legacy:${s.symbol}:${ref}`, kind, trade_date: d, trade_time: time(t), quantity, amount: null, ratio: null,
      price: s.minor ? dec(price).div(100).toFixed() : price, fee: '0', tax: '0', note,
    })
  }
  const activeSales = new Set<string>()

  for (const stock of dump.portfolio) {
    const s = get(stock.symbol, stock.name, stock.currency)
    if (!s) continue
    const p = stock.purchases
    const buys: OldBuy[] = Array.isArray(p) ? p : p?.buys ?? [{ id: `${stock.id ?? ''}_0`, buyPrice: stock.buyPrice, shares: stock.shares, buyDate: stock.buyDate, buyTime: stock.buyTime }]
    const sales: OldSale[] = stock.sales ?? (Array.isArray(p) ? [] : p?.sales ?? [])
    buys.forEach((b, i) => { add(s, 'buy', `buy:${b.id ?? i}`, b.shares, b.buyPrice, b.buyDate, b.buyTime); s.oldQuantity = s.oldQuantity.add(Number(b.shares) || 0) })
    sales.forEach((v, i) => {
      if (v.id) activeSales.add(v.id)
      add(s, 'sell', `sell:${v.id ?? i}`, v.shares, v.sellPrice, v.sellDate, v.sellTime)
      s.oldQuantity = s.oldQuantity.sub(Number(v.shares) || 0)
      s.oldRealized = s.oldRealized.add(Number(v.realizedPL ?? (Number(v.sellPrice) - Number(v.avgBuyPrice)) * Number(v.shares)) || 0)
    })
    const target = clean(stock.targetPrice ?? stock.target_price)
    if (target) s.sellTarget = s.minor ? dec(target).div(100).toFixed() : target
  }
  dump.trades.forEach((t, i) => {
    if (t.type !== 'sell' || (t.id && activeSales.has(t.id))) return
    const s = get(t.symbol, t.name, t.currency)
    if (!s) return
    const ref = t.id ?? String(i)
    const before = s.raw.length
    add(s, 'buy', `rebuilt:${ref}`, t.shares, t.avgBuyPrice, t.date, '00:00', 'Rekonstruiert: Das Altsystem hat den ursprünglichen Kauf gelöscht. Einstand laut Verkaufsprotokoll, Kaufdatum unbekannt.')
    if (s.raw.length > before) s.reconstructed++
    add(s, 'sell', `sell:${ref}`, t.shares, t.price, t.date, t.time)
    s.oldRealized = s.oldRealized.add(Number(t.realizedPL) || 0)
  })
  for (const w of dump.watchlist) { const s = get(w.sym, w.name, w.currency); if (s) s.watched = true }
  return [...map.values()].sort((a, b) => a.symbol.localeCompare(b.symbol))
}

const asTx = (t: RawTx, currency: string, fx_rate: string, fallbackDate: string, n: number): Transaction => ({
  ...t, id: t.import_ref, security_id: t.symbol, currency, fx_rate, trade_date: t.trade_date ?? fallbackDate, updated_at: '', created_at: String(n).padStart(9, '0'),
})
export interface LegacyCheck { quantity: Dec; realized: Dec; error: string | null; quantityMatches: boolean; realizedMatches: boolean }
/** Rechnet die Altbuchungen in Handelswährung nach und vergleicht mit den gespeicherten Altwerten. */
export function checkLegacy(s: LegacySymbol, fallbackDate: string): LegacyCheck {
  try {
    const l = buildLedger(s.raw.map((t, n) => asTx(t, s.currency, '1', fallbackDate, n)))
    const realized = s.minor ? l.realized.mul(100) : l.realized
    return { quantity: l.quantity, realized, error: null, quantityMatches: l.quantity.sub(s.oldQuantity).abs().lt(0.000001), realizedMatches: realized.sub(s.oldRealized).abs().lt(0.01) }
  } catch (e) {
    if (!(e instanceof OversoldError)) throw e
    return { quantity: dec(0), realized: dec(0), error: e.message, quantityMatches: false, realizedMatches: false }
  }
}

export interface LegacyChoice { include: boolean; currency: string }
export function finishLegacy(symbols: LegacySymbol[], choices: Record<string, LegacyChoice>, fx: FxTable, fallbackDate: string): ImportPayload {
  const payload: ImportPayload = { securities: [], transactions: [] }
  for (const s of symbols) {
    const c = choices[s.symbol]
    if (!c?.include) continue
    if (!/^[A-Z]{3}$/.test(c.currency)) throw new Error(`${s.symbol}: Bitte die Währung angeben.`)
    payload.securities.push({ symbol: s.symbol, name: s.name, currency: c.currency, exchange: '', watched: s.watched, sell_target: c.currency === s.currency ? s.sellTarget : null, buy_target: null, note: '' })
    for (const t of s.raw) {
      const trade_date = t.trade_date ?? fallbackDate
      const rate = fxAt(fx, c.currency, trade_date)
      if (!rate) throw new Error(`${s.symbol}: Für ${c.currency} am ${trade_date} liegt kein Umrechnungskurs vor.`)
      payload.transactions.push({ ...t, trade_date, currency: c.currency, fx_rate: dec(rate).toFixed() })
    }
  }
  return payload
}
