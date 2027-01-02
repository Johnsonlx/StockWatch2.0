/** Demobetrieb: erfundene Firmen, erfundene Kurse, nichts wird gespeichert. Die Oberfläche weist dauerhaft darauf hin. */
import { todayIso } from '../core/format'
import { dueDates } from '../core/plans'
import { BENCHMARKS } from '../core/benchmark'
import { buildLedger } from '../core/ledger'
import type { CashEntry, DepotInfo, Extras, FxTable, History, LogEntry, PlanRun, Quote, SavingsPlan, SecurityDraft, Security, Series, Transaction, TransactionDraft } from '../core/types'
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

  const extras: Extras = { prefs: {}, alertEmail: 'demo@example.org', taxYears: [], alerts: [], alertExtras: true, lastRun: now.toISOString(), lastResult: 'Demobetrieb' }
  let n = 0
  const stamp = () => new Date(now.getTime() + ++n).toISOString()
  let securities: Security[] = FIRMS.map(f => ({ id: f.symbol, symbol: f.symbol, name: f.name, currency: f.currency, exchange: 'Demobörse', watched: false, sell_target: null, buy_target: null, note: '', sector: null, country: null, asset_class: null, target_weight: null, tax_class: null, created_at: stamp(), updated_at: stamp() }))
  Object.assign(securities[0]!, { sell_target: '70', note: 'Beispielnotiz: Halten, solange die Auftragslage wächst.' })
  Object.assign(securities[3]!, { watched: true, buy_target: '32' })
  Object.assign(securities[5]!, { watched: true, buy_target: '80' })
  ;['40', '25', '25', '10'].forEach((w, i) => Object.assign(securities[i]!, { target_weight: w }))
  Object.assign(securities[1]!, { country: 'AT' })
  let transactions: Transaction[] = []
  let depots: DepotInfo[] = [{ id: 'd1', name: 'Hauptdepot', is_main: true, archived: false, cash_since: null, import_ref: null, created_at: stamp() }, { id: 'd2', name: 'Zweitdepot (Demo)', is_main: false, archived: false, cash_since: ago(80), import_ref: null, created_at: stamp() }]
  let cash: CashEntry[] = [{ id: 'c1', depot_id: 'd2', kind: 'deposit', entry_date: ago(80), amount: '1500', tax: '0', note: '', import_ref: null, created_at: stamp() }, { id: 'c2', depot_id: 'd2', kind: 'interest', entry_date: ago(20), amount: '4.2', tax: '0', note: '', import_ref: null, created_at: stamp() }]
  let plans: SavingsPlan[] = [{ id: 'p1', security_id: 'ALQ.DEMO', depot_id: 'd2', amount: '100', fee: '1', rhythm: 'month', start_date: ago(70), end_date: null, active: true, import_ref: null, created_at: stamp() }]
  let runs: PlanRun[] = []
  const book = (i: number, kind: Transaction['kind'], days: number, q: number, fee = '1', depot_id = 'd1') => {
    const f = FIRMS[i]!, d = ago(days), px = lookup(prices.get(f.symbol), d)!
    transactions.push({ id: crypto.randomUUID(), security_id: f.symbol, depot_id, to_depot_id: null, kind, trade_date: d, trade_time: null, quantity: kind === 'dividend' ? null : String(q), price: kind === 'dividend' ? null : String(px), amount: kind === 'dividend' ? String(q) : null, ratio: null, currency: f.currency, fx_rate: String(rate(f.currency, d)), fee: kind === 'dividend' ? '0' : fee, tax: '0', note: '', import_ref: null, created_at: stamp(), updated_at: stamp() })
  }
  book(0, 'buy', 700, 40); book(1, 'buy', 640, 25); book(2, 'buy', 560, 30); book(0, 'buy', 430, 20); book(4, 'buy', 410, 8)
  book(1, 'dividend', 390, 62.5); book(2, 'sell', 300, 12); book(3, 'buy', 280, 60); book(4, 'sell', 220, 8); book(5, 'buy', 210, 15)
  book(3, 'sell', 150, 60); book(5, 'sell', 95, 15); book(0, 'dividend', 80, 48); book(2, 'buy', 60, 6); book(1, 'sell', 30, 10); book(3, 'buy', 70, 3.5, '1', 'd2'); book(3, 'buy', 40, 3.25, '1', 'd2')
  runs = [70, 40].map((n, i) => ({ plan_id: 'p1', due_date: dueDates(plans[0]!, now.toISOString().slice(0, 10))[i]!, status: 'booked', transaction_id: transactions.find(t => t.depot_id === 'd2' && t.trade_date === ago(n))!.id }))

  extras.alerts = [
    { id: 'a1', security_id: 'MOOS.DEMO', kind: 'buy', price: null, enabled: true, waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, mail_error: null, created_at: stamp() },
    { id: 'a2', security_id: 'FJRB.DEMO', kind: 'above', price: '150', enabled: true, waiting: false, triggered_at: new Date(now.getTime() - 2 * DAY).toISOString(), triggered_price: '150.4', quote_at: new Date(now.getTime() - 2 * DAY).toISOString(), mail_state: 'sent', mail_error: null, created_at: stamp() },
  ]
  const log: LogEntry[] = []
  const note = (t: Transaction | undefined, after: Transaction | null = null) => { const s = t && securities.find(x => x.id === t.security_id); if (t && s) log.unshift({ id: log.length + 1, transaction_id: t.id, action: after ? 'update' : 'delete', security: { symbol: s.symbol, name: s.name, currency: s.currency, exchange: s.exchange }, before: t, after, at: stamp() }) }
  const verify = (list: Transaction[]) => { for (const s of securities) { try { buildLedger(list.filter(t => t.security_id === s.id)) } catch (e) { throw new AppError(`Nicht gespeichert: ${(e as Error).message}`) } } transactions = list }
  const ensure = (s: SecurityDraft): Security => {
    let x = securities.find(y => y.symbol === s.symbol)
    if (!x) { x = { watched: false, sell_target: null, buy_target: null, note: '', sector: null, country: null, asset_class: null, target_weight: null, tax_class: null, ...s, id: crypto.randomUUID(), created_at: stamp(), updated_at: stamp() }; securities = [...securities, x] }
    return x
  }
  const all = () => ({ securities: [...securities], transactions: [...transactions], depots: [...depots], cash: [...cash], plans: [...plans], runs: [...runs] })
  const put = <T extends { id: string }>(list: T[], x: Partial<T> & { id: string }, fresh: object): T[] => (list.some(y => y.id === x.id) ? list.map(y => (y.id === x.id ? { ...y, ...x } : y)) : [...list, { ...fresh, ...x } as unknown as T])
  const full = (t: TransactionDraft, security_id: string): Transaction => ({ ...t, security_id, created_at: stamp(), updated_at: stamp() })
  return {
    demo: true,
    load: async () => ({ ...all(), extended: true, classified: true, taxed: true }),
    async addTransaction(s, t, plan) {
      if (plan && runs.some(r => r.plan_id === plan.id && r.due_date === plan.due)) throw new AppError('Dieser Termin ist schon erledigt. Es wurde nichts gebucht.')
      if (!transactions.some(x => x.id === t.id)) verify([...transactions, full(t, ensure(s).id)])
      if (plan) runs = [...runs, { plan_id: plan.id, due_date: plan.due, status: 'booked', transaction_id: t.id }]
    },
    async saveDepot(d) { if (depots.some(x => x.id !== d.id && x.name.trim().toLowerCase() === d.name.trim().toLowerCase())) throw new AppError('Ein Depot mit diesem Namen gibt es schon.'); depots = put(depots, d, { is_main: false, import_ref: null, created_at: stamp() }) },
    async saveCash(e) { cash = put(cash, e, { import_ref: null, created_at: stamp() }) },
    async deleteCash(id) { cash = cash.filter(c => c.id !== id) },
    async savePlan(p) { plans = put(plans, p, { import_ref: null, created_at: stamp() }) },
    async deletePlan(id) { plans = plans.filter(p => p.id !== id); runs = runs.filter(r => r.plan_id !== id) },
    async closePlanDate(r) { runs = [...runs, r] },
    async reopenPlanDate(id, due) { runs = runs.filter(r => !(r.plan_id === id && r.due_date === due)) },
    async updateTransaction(old, t) { verify(transactions.map(x => (x.id === old.id ? { ...x, ...t, updated_at: stamp() } : x))); note(old, transactions.find(x => x.id === old.id)) },
    async deleteTransaction(id) { const t = transactions.find(x => x.id === id); verify(transactions.filter(x => x.id !== id)); runs = runs.filter(r => r.transaction_id !== id); note(t) },
    async addSecurity(s) { const x = ensure(s); securities = securities.map(y => (y.id === x.id ? { ...y, watched: s.watched ?? true } : y)) },
    async updateSecurity(id, patch) { securities = securities.map(s => (s.id === id ? { ...s, ...patch } : s)) },
    async deleteSecurity(id) { transactions.filter(t => t.security_id === id).forEach(t => note(t)); securities = securities.filter(s => s.id !== id); transactions = transactions.filter(t => t.security_id !== id); plans = plans.filter(p => p.security_id !== id) },
    async importData(p) {
      const before = securities.length
      p.securities.forEach(ensure)
      const fresh = p.transactions.filter(t => !transactions.some(x => (x.import_ref ?? `tx:${x.id}`) === t.import_ref))
      verify([...transactions, ...fresh.map(({ symbol, depot, to_depot, depot_id, to_depot_id, ...t }) => full({ ...t, depot_id: depot_id ?? depot ?? 'd1', to_depot_id: to_depot_id ?? to_depot ?? null, id: crypto.randomUUID() }, securities.find(s => s.symbol === symbol)!.id))])
      return { securities: securities.length - before, transactions: fresh.length, skipped: p.transactions.length - fresh.length }
    },
    async deleteAll() { securities = []; transactions = []; cash = []; plans = []; runs = []; depots = depots.filter(d => d.is_main).map(d => ({ ...d, cash_since: null })); log.length = 0 },
    log: async () => [...log],
    extras: async () => structuredClone(extras),
    async savePrefs(p) { Object.assign(extras.prefs, p) },
    async saveAlertEmail(e) { extras.alertEmail = e.trim() || null },
    async saveTaxYear(y) { extras.taxYears = [...extras.taxYears.filter(x => x.year !== y.year), y] },
    async addAlert(a) {
      if (a.price === null && extras.alerts.some(x => x.security_id === a.security_id && x.kind === a.kind)) throw new AppError('Für dieses Ziel gibt es schon einen Alarm.')
      extras.alerts.push({ enabled: true, paused: false, channel: null, ...a, id: crypto.randomUUID(), waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, mail_error: null, created_at: stamp() })
    },
    async updateAlert(id, p) { extras.alerts = extras.alerts.map(a => (a.id === id ? { ...a, ...p } : a)) },
    async deleteAlert(id) { extras.alerts = extras.alerts.filter(a => a.id !== id) },
    alertLog: async () => ({ events: [{ id: 2, alert_id: 'a2', symbol: 'FJRB.DEMO', name: 'Fjord Robotics (Demo)', event: 'mail_sent', detail: '', at: ago(2) + 'T16:46:00Z' }, { id: 1, alert_id: 'a2', symbol: 'FJRB.DEMO', name: 'Fjord Robotics (Demo)', event: 'triggered', detail: '150.4', at: ago(2) + 'T16:45:00Z' }], runs: [{ at: ago(1) + 'T16:45:00Z', result: '2 geprüft, 0 ausgelöst (Demo)' }] }),
    async saveAlertChannel(c) { extras.alertChannel = c },
    push: async () => ({ key: null, devices: [] }), savePush: async () => {}, deletePush: async () => {}, testPush: async () => ({ ok: false, reason: 'Im Demobetrieb nicht möglich.' }),
    access: async () => null, admin: async () => { throw new Error('KEIN_ADMIN') }, logError: async () => {}, errors: async () => [], clearErrors: async () => {},
    testAlertMail: async () => ({ ok: false, reason: 'Im Demobetrieb werden keine E-Mails gesendet.' }),
    restoreExtras: async () => {},
    safety: async () => ({ backups: [3, 10, 17].map((n, i) => ({ id: 3 - i, created_at: ago(n) + 'T03:15:00Z', securities: securities.length, transactions: transactions.length, bytes: 9400 })), sources: [{ source: 'EZB', last_ok: stamp(), last_error_at: null, last_error: null }, { source: 'Yahoo', last_ok: stamp(), last_error_at: ago(6) + 'T09:12:00Z', last_error: 'HTTP 429' }] }),
    backup: async () => makeBackup(all(), stamp(), extras),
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
    profiles: async symbols => Object.fromEntries(FIRMS.map((f, i) => [f.symbol, { type: 'EQUITY', sector: ['Energy', 'Industrials', 'Technology', 'Consumer Defensive', 'Technology', 'Healthcare'][i]!, country: ['DE', 'DE', 'NO', null, 'US', 'DE'][i]! }] as const).filter(([s]) => symbols.includes(s))),
    earnings: async symbols => ({ keyed: true, earnings: Object.fromEntries(symbols.filter(s => s === 'FJRB.DEMO').map(s => [s, [{ date: ago(-37), hour: 'amc' }]])) }),
    news: async symbols => ({ stale: false, asOf: new Date().toISOString(), errors: {}, news: Object.fromEntries(FIRMS.filter(f => symbols.includes(f.symbol)).map((f, i) => [f.symbol, [['legt Quartalszahlen vor', 3], ['baut Standort aus', 50]].map(([t, h], k) => ({ title: `${f.name.replace(' (Demo)', '')} ${t} (erfundene Demo-Meldung)`, source: 'Demo-Zeitung', at: new Date(Date.now() - ((h as number) + i * 5) * 3_600_000).toISOString(), url: `https://example.com/demo-${i}-${k}` }))])) }),
    async search(q) { const x = q.toLowerCase(); return FIRMS.filter(f => (f.symbol + f.name).toLowerCase().includes(x)).map(f => ({ symbol: f.symbol, name: f.name, exchange: 'Demobörse', type: 'Aktie' })) },
  }
}
