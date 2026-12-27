/** Demobetrieb: erfundene Firmen, erfundene Kurse, nichts wird gespeichert. Die Oberfläche weist dauerhaft darauf hin. */
import { todayIso } from '../core/format'
import { BENCHMARKS } from '../core/benchmark'
import { buildLedger } from '../core/ledger'
import type { Extras, FxTable, History, LogEntry, Quote, SecurityDraft, Security, Series, Transaction, TransactionDraft } from '../core/types'
import { makeBackup } from '../core/transfer'
import { lookup } from '../core/valuation'
import { AppError, type Store } from './store'

const FIRMS = [
  { symbol: 'NLE.DEMO', name: 'Nordlicht Energie (Demo)', currency: 'EUR', start: 42, end: 61, vol: 0.016 },
  { symbol: 'KWS.DEMO', name: 'Kranwerk Süd (Demo)', currency: 'EUR', start: 118, end: 104, vol: 0.013 },
  { symbol: 'FJRB.DEMO', name: 'Fjord Robotics (Demo)', currency: 'USD', start: 74, end: 152, vol: 0.022 },
  { symbol: 'ALQ.DEMO', name: 'Alpenquell Getränke (Demo)', currency: 'EUR', start: 27, end: 31, vol: 0.009 },
  { symbol: 'TIDE.DEMO', name: 'Tidewater Cloud (Demo)', currency: 'USD', start: 210, end: 176, vol: 0.021 },
  { symbol: 'MOOS.DEMO', name: 'Moosbach Pharma (Demo)', currency: 'EUR', start: 63, end: 88, vol: 0.015 },
]
const DAY = 86_400_000
const DAYS = 760
export function demoStore(now = new Date()): Store {
  const ago = (n: number) => todayIso(new Date(now.getTime() - n * DAY))
  let seed = 7
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const walk = (start: number, end: number, vol: number): Series => {
    const noise: number[] = [0]
    for (let i = 1; i <= DAYS; i++) noise.push(noise[i - 1]! + (rnd() + rnd() + rnd() - 1.5) * vol)
    const drift = noise[DAYS]!
    return noise.map((v, i): [string, number] => [ago(DAYS - i), Number((start * Math.pow(end / start, i / DAYS) * Math.exp(v - (drift * i) / DAYS)).toFixed(2))])
      .filter(([d]) => ![0, 6].includes(new Date(d + 'T12:00').getDay()))
  }
  const prices = new Map(FIRMS.map(f => [f.symbol, walk(f.start, f.end, f.vol)]))
  const usd: Series = walk(1.07, 1.13, 0.003).map(([d, v]) => [d, Number(v.toFixed(4))])
  const market = new Map(BENCHMARKS.map((b, i) => [b.symbol, walk(100, 118 + i * 4, 0.008)]))
  const rate = (c: string, d: string) => (c === 'EUR' ? 1 : lookup(usd, d)!)

  const extras: Extras = { prefs: {}, alertEmail: 'demo@example.org', taxYears: [], alerts: [], lastRun: now.toISOString(), lastResult: 'Demobetrieb' }
  let n = 0
  const stamp = () => new Date(now.getTime() + ++n).toISOString()
  let securities: Security[] = FIRMS.map(f => ({ id: f.symbol, symbol: f.symbol, name: f.name, currency: f.currency, exchange: 'Demobörse', watched: false, sell_target: null, buy_target: null, note: '', created_at: stamp(), updated_at: stamp() }))
  Object.assign(securities[0]!, { sell_target: '70', note: 'Beispielnotiz: Halten, solange die Auftragslage wächst.' })
  Object.assign(securities[3]!, { watched: true, buy_target: '32' })
  Object.assign(securities[5]!, { watched: true, buy_target: '80' })
  let transactions: Transaction[] = []
  const book = (i: number, kind: Transaction['kind'], days: number, q: number, fee = '1') => {
    const f = FIRMS[i]!, d = ago(days), px = lookup(prices.get(f.symbol), d)!
    transactions.push({ id: crypto.randomUUID(), security_id: f.symbol, kind, trade_date: d, trade_time: null, quantity: kind === 'dividend' ? null : String(q), price: kind === 'dividend' ? null : String(px), amount: kind === 'dividend' ? String(q) : null, ratio: null, currency: f.currency, fx_rate: String(rate(f.currency, d)), fee: kind === 'dividend' ? '0' : fee, tax: '0', note: '', import_ref: null, created_at: stamp(), updated_at: stamp() })
  }
  book(0, 'buy', 700, 40); book(1, 'buy', 640, 25); book(2, 'buy', 560, 30); book(0, 'buy', 430, 20); book(4, 'buy', 410, 8)
  book(1, 'dividend', 390, 62.5); book(2, 'sell', 300, 12); book(3, 'buy', 280, 60); book(4, 'sell', 220, 8); book(5, 'buy', 210, 15)
  book(3, 'sell', 150, 60); book(5, 'sell', 95, 15); book(0, 'dividend', 80, 48); book(2, 'buy', 60, 6); book(1, 'sell', 30, 10)

  extras.alerts = [
    { id: 'a1', security_id: 'MOOS.DEMO', kind: 'buy', price: null, enabled: true, waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, mail_error: null, created_at: stamp() },
    { id: 'a2', security_id: 'FJRB.DEMO', kind: 'above', price: '150', enabled: true, waiting: false, triggered_at: new Date(now.getTime() - 2 * DAY).toISOString(), triggered_price: '150.4', quote_at: new Date(now.getTime() - 2 * DAY).toISOString(), mail_state: 'sent', mail_error: null, created_at: stamp() },
  ]
  const log: LogEntry[] = []
  const note = (t: Transaction | undefined, after: Transaction | null = null) => { const s = t && securities.find(x => x.id === t.security_id); if (t && s) log.unshift({ id: log.length + 1, transaction_id: t.id, action: after ? 'update' : 'delete', security: { symbol: s.symbol, name: s.name, currency: s.currency, exchange: s.exchange }, before: t, after, at: stamp() }) }
  const verify = (list: Transaction[]) => { for (const s of securities) { try { buildLedger(list.filter(t => t.security_id === s.id)) } catch (e) { throw new AppError(`Nicht gespeichert: ${(e as Error).message}`) } } transactions = list }
  const ensure = (s: SecurityDraft): Security => {
    let x = securities.find(y => y.symbol === s.symbol)
    if (!x) { x = { watched: false, sell_target: null, buy_target: null, note: '', ...s, id: crypto.randomUUID(), created_at: stamp(), updated_at: stamp() }; securities = [...securities, x] }
    return x
  }
  const full = (t: TransactionDraft, security_id: string): Transaction => ({ ...t, security_id, created_at: stamp(), updated_at: stamp() })
  return {
    demo: true,
    load: async () => ({ securities: [...securities], transactions: [...transactions] }),
    async addTransaction(s, t) { if (!transactions.some(x => x.id === t.id)) verify([...transactions, full(t, ensure(s).id)]) },
    async updateTransaction(old, t) { verify(transactions.map(x => (x.id === old.id ? { ...x, ...t, updated_at: stamp() } : x))); note(old, transactions.find(x => x.id === old.id)) },
    async deleteTransaction(id) { const t = transactions.find(x => x.id === id); verify(transactions.filter(x => x.id !== id)); note(t) },
    async addSecurity(s) { const x = ensure(s); securities = securities.map(y => (y.id === x.id ? { ...y, watched: s.watched ?? true } : y)) },
    async updateSecurity(id, patch) { securities = securities.map(s => (s.id === id ? { ...s, ...patch } : s)) },
    async deleteSecurity(id) { transactions.filter(t => t.security_id === id).forEach(t => note(t)); securities = securities.filter(s => s.id !== id); transactions = transactions.filter(t => t.security_id !== id) },
    async importData(p) {
      const before = securities.length
      p.securities.forEach(ensure)
      const fresh = p.transactions.filter(t => !transactions.some(x => (x.import_ref ?? `tx:${x.id}`) === t.import_ref))
      verify([...transactions, ...fresh.map(({ symbol, ...t }) => full({ ...t, id: crypto.randomUUID() }, securities.find(s => s.symbol === symbol)!.id))])
      return { securities: securities.length - before, transactions: fresh.length, skipped: p.transactions.length - fresh.length }
    },
    async deleteAll() { securities = []; transactions = []; log.length = 0 },
    log: async () => [...log],
    extras: async () => structuredClone(extras),
    async savePrefs(p) { Object.assign(extras.prefs, p) },
    async saveAlertEmail(e) { extras.alertEmail = e.trim() || null },
    async saveTaxYear(y) { extras.taxYears = [...extras.taxYears.filter(x => x.year !== y.year), y] },
    async addAlert(a) {
      if (a.price === null && extras.alerts.some(x => x.security_id === a.security_id && x.kind === a.kind)) throw new AppError('Für dieses Ziel gibt es schon einen Alarm.')
      extras.alerts.push({ ...a, id: crypto.randomUUID(), enabled: true, waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, mail_error: null, created_at: stamp() })
    },
    async updateAlert(id, p) { extras.alerts = extras.alerts.map(a => (a.id === id ? { ...a, ...p } : a)) },
    async deleteAlert(id) { extras.alerts = extras.alerts.filter(a => a.id !== id) },
    alertLog: async () => ({ events: [{ id: 2, alert_id: 'a2', symbol: 'FJRB.DEMO', name: 'Fjord Robotics (Demo)', event: 'mail_sent', detail: '', at: ago(2) + 'T16:46:00Z' }, { id: 1, alert_id: 'a2', symbol: 'FJRB.DEMO', name: 'Fjord Robotics (Demo)', event: 'triggered', detail: '150.4', at: ago(2) + 'T16:45:00Z' }], runs: [{ at: ago(1) + 'T16:45:00Z', result: '2 geprüft, 0 ausgelöst (Demo)' }] }),
    testAlertMail: async () => ({ ok: false, reason: 'Im Demobetrieb werden keine E-Mails gesendet.' }),
    restoreExtras: async () => {},
    safety: async () => ({ backups: [3, 10, 17].map((n, i) => ({ id: 3 - i, created_at: ago(n) + 'T03:15:00Z', securities: securities.length, transactions: transactions.length, bytes: 9400 })), sources: [{ source: 'EZB', last_ok: stamp(), last_error_at: null, last_error: null }, { source: 'Yahoo', last_ok: stamp(), last_error_at: ago(6) + 'T09:12:00Z', last_error: 'HTTP 429' }] }),
    backup: async () => makeBackup(securities, transactions, stamp(), extras),
    async quotes(symbols) {
      const quotes: Record<string, Quote> = {}, errors: Record<string, string> = {}
      for (const s of symbols) {
        const f = FIRMS.find(x => x.symbol === s), c = prices.get(s)
        if (!f || !c) { errors[s] = 'Im Demobetrieb gibt es nur Kurse der Beispielfirmen'; continue }
        quotes[s] = { symbol: s, name: f.name, exchange: 'Demobörse', currency: f.currency, price: c.at(-1)![1], previousClose: c.at(-2)![1], asOf: `${c.at(-1)![0]}T16:35:00Z`, source: 'erfundene Demodaten', stale: false }
      }
      return { quotes, errors }
    },
    async history(symbols, from) {
      const history: Record<string, History> = {}, errors: Record<string, string> = {}
      const start = todayIso(new Date(Date.parse(from) - 14 * DAY))
      for (const s of symbols) { const f = FIRMS.find(x => x.symbol === s); if (!f && market.has(s)) history[s] = { symbol: s, currency: 'EUR', closes: market.get(s)!.filter(c => c[0] >= start), splits: [], dividends: [] }; else if (f) history[s] = { symbol: s, currency: f.currency, closes: prices.get(s)!.filter(c => c[0] >= start), splits: [], dividends: s === 'NLE.DEMO' ? [[ago(445), 0.72], [ago(83), 0.8]] : s === 'KWS.DEMO' ? [[ago(393), 2.5], [ago(28), 2.6]] : [] }; else errors[s] = 'Keine Kurshistorie' }
      return { history, errors }
    },
    async fx(currencies) { const rates: FxTable = {}; if (currencies.includes('USD')) rates.USD = usd; return { rates, errors: Object.fromEntries(currencies.filter(c => c !== 'USD').map(c => [c, 'Kein Umrechnungskurs'])) } },
    async intraday(symbol, range) {
      const f = FIRMS.find(x => x.symbol === symbol), c = prices.get(symbol)
      if (!f || !c) return null
      const days = c.slice(range === '1d' ? -2 : -6), points: Series = []
      // erfundener Tagesverlauf von 09:00 bis 17:30 Uhr zwischen den Schlusskursen
      for (let k = 1; k < days.length; k++) {
        const step = range === '1d' ? 5 : 30, n = 510 / step
        for (let i = 0; i <= n; i++) {
          const wave = Math.sin(i * 0.7 + k) * Math.sin((Math.PI * i) / n) * f.vol * 0.6
          points.push([new Date(Date.parse(`${days[k]![0]}T07:00:00Z`) + i * step * 60_000).toISOString(), Number(((days[k - 1]![1] + ((days[k]![1] - days[k - 1]![1]) * i) / n) * (1 + wave)).toFixed(2))])
        }
      }
      return { symbol, currency: f.currency, previous: days[0]![1], points, stale: false }
    },
    async search(q) { const x = q.toLowerCase(); return FIRMS.filter(f => (f.symbol + f.name).toLowerCase().includes(x)).map(f => ({ symbol: f.symbol, name: f.name, exchange: 'Demobörse', type: 'Aktie' })) },
  }
}
