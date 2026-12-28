import { afterEach, describe, expect, it } from 'vitest'
import { compare, failed, totalReturn } from '../../src/core/benchmark'
import { dividendRows, entitledShares, marketYield, sharesBefore, similarDividend, trailingYear } from '../../src/core/dividends'
import { amount, eur, eurSigned, money, pct, qty, setPrivate } from '../../src/core/format'
import { buildLedger } from '../../src/core/ledger'
import { buildSeries } from '../../src/core/performance'
import { allocation, concentration, moves } from '../../src/core/portfolio'
import { lastDays } from '../../src/core/ranges'
import { emptyYear, taxOverview } from '../../src/core/tax'
import { makeBackup, readBackup } from '../../src/core/transfer'
import type { History, Quote, Security, Transaction } from '../../src/core/types'
import { buildPositions } from '../../src/core/valuation'
import { alertMail, reached, type OpenAlert } from '../../supabase/functions/market/providers'
import { buy, data, div, sell, split } from './helpers'

const sec = (id: string, currency = 'EUR'): Security => ({ id, symbol: id.toUpperCase(), name: id, currency, exchange: '', watched: false, sell_target: null, buy_target: null, note: '', sector: null, country: null, asset_class: null, target_weight: null, created_at: '', updated_at: '' })
const quote = (id: string, price: number, prev: number | null, o: Partial<Quote> = {}): Quote => ({ symbol: id.toUpperCase(), name: id, exchange: '', currency: 'EUR', price, previousClose: prev, asOf: '2026-12-23T16:35:00Z', source: 'T', stale: false, ...o })
const on = (id: string) => ({ security_id: id })
const fx = { USD: [['2025-01-01', 1.25]] as [string, number][] }

describe('Aufteilung', () => {
  const p = buildPositions([sec('a'), sec('b', 'USD'), sec('c'), sec('leer')], [buy('2025-01-02', 6, 50, on('a')), buy('2025-01-02', 10, 10, { ...on('b'), currency: 'USD', fx_rate: '1.25' }), buy('2025-01-02', 1, 100, on('c'))],
    { A: quote('a', 100, 99), B: quote('b', 25, 25, { currency: 'USD' }), LEER: quote('leer', 9, 9) }, fx, '2026-12-26')
  it('rechnet nach Marktwert in EUR, nicht nach Stückzahl, und nennt fehlende Kurse', () => {
    const a = allocation(p, 'value')
    expect(a.securities.map(s => [s.symbol, s.amount.toNumber(), s.share])).toEqual([['A', 600, 75], ['B', 200, 25]]) // 10 × 25 USD / 1,25
    expect(a.currencies.map(c => [c.key, c.share])).toEqual([['EUR', 75], ['USD', 25]])
    expect(a.missing).toEqual(['C'])
  })
  it('nach Kaufwert sind alle offenen Positionen dabei', () => {
    const a = allocation(p, 'cost')
    expect(a.missing).toEqual([]); expect(a.total.toNumber()).toBe(480) // 300 + 80 + 100
    expect(a.securities.reduce((s, x) => s + x.share, 0)).toBeCloseTo(100)
  })
  it('Konzentration: wirksame Anzahl und Schwellen', () => {
    const c = concentration(allocation(p, 'value'))
    expect(c.effective).toBeCloseTo(1 / (0.5625 + 0.0625)); expect(c.notes[0]).toContain('a (75\u00a0%), b (25\u00a0%)')
  })
})
describe('Tagesbewegungen', () => {
  it('trennt Gewinner und Verlierer, lässt veraltete, alte und verkaufte aus', () => {
    const s = ['a', 'b', 'c', 'd', 'e', 'f'].map(x => sec(x)), t = [...s.slice(0, 5).map(x => buy('2025-01-02', 2, 10, on(x.id))), buy('2025-01-02', 1, 1, on('f')), sell('2025-01-03', 1, 1, on('f'))]
    const m = moves(buildPositions(s, t, { A: quote('a', 11, 10), B: quote('b', 9, 10), C: quote('c', 20, 10, { stale: true }), D: quote('d', 20, 10, { asOf: '2026-12-22T16:00:00Z' }), F: quote('f', 20, 10) }, {}, '2026-12-26'))
    expect(m.date).toBe('2026-12-23')
    expect(m.winners.map(x => x.position.security.id)).toEqual(['a']); expect(m.winners[0]!.change.toNumber()).toBe(2)
    expect(m.losers.map(x => x.position.security.id)).toEqual(['b'])
    expect(m.excluded).toEqual([{ symbol: 'C', why: 'Kurs veraltet' }, { symbol: 'D', why: 'letzter Kurs vom 22.12.' }, { symbol: 'E', why: 'kein Kurs' }])
  })
})
describe('Marktvergleich', () => {
  const closes = (v: number[]): [string, number][] => v.map((x, i) => [`2026-01-0${5 + i}`, x])
  const s = [sec('a')], h = { A: { symbol: 'A', currency: 'EUR', closes: closes([100, 110, 110, 121]), splits: [] } }
  const bench = closes([1000, 1050, 1050, 1100])
  const run = (t: Transaction[], from: string | null = null) => compare(buildSeries(s, t, h, {}, '2026-01-08').points, bench, from)
  it('Einzahlung während des Zeitraums verändert den Vergleich nicht', () => {
    const plain = run([buy('2026-01-05', 1, 100, on('a'))]), more = run([buy('2026-01-05', 1, 100, on('a')), buy('2026-01-07', 50, 110, on('a'))])
    if (failed(plain) || failed(more)) throw new Error('Vergleich fehlt')
    expect(plain.portfolio).toBeCloseTo(21); expect(more.portfolio).toBeCloseTo(21)
    expect(plain.benchmark).toBeCloseTo(10); expect(plain.diff).toBeCloseTo(11)
    expect(plain.points[0]).toEqual({ date: '2026-01-05', value: 0, base: 0 })
  })
  it('Teilzeitraum beginnt für beide am Schlusskurs davor', () => {
    const r = run([buy('2026-01-05', 1, 100, on('a'))], '2026-01-07'); if (failed(r)) throw new Error()
    expect(r.from).toBe('2026-01-06'); expect(r.portfolio).toBeCloseTo(10); expect(r.benchmark).toBeCloseTo((1100 / 1050 - 1) * 100); expect(r.shortened).toBe(false)
  })
  it('keine Zahl bei zu kurzer oder veralteter Historie', () => {
    const p = buildSeries(s, [buy('2026-01-05', 1, 100, on('a'))], h, {}, '2026-01-08').points
    expect(failed(compare(p, bench.slice(2), null))).toBe(true)
    expect(failed(compare(p, [['2025-12-20', 1]], null))).toBe(true)
    expect(failed(compare(p, [], null))).toBe(true)
  })
  it('Dividende zählt auf beiden Seiten, Währung wird umgerechnet', () => {
    const b: History = { symbol: 'X', currency: 'USD', closes: [['2026-01-05', 100], ['2026-01-06', 95]], splits: [], dividends: [['2026-01-06', 5]] }
    const r = totalReturn(b, { USD: [['2026-01-01', 1], ['2026-01-06', 0.5]] })
    expect(r[0]![1]).toBe(100); expect(r[1]![1]).toBeCloseTo(200) // Kurs + Dividende = 100 USD, Dollar doppelt so viel wert
  })
})
describe('Dividenden', () => {
  const hist: History = { symbol: 'A', currency: 'EUR', closes: [], splits: [], dividends: [['2025-05-14', 2.35], ['2026-05-06', 2.5]] }
  it('Jahreszahler mit verschobenem Termin zählt nur einmal', () => {
    expect(trailingYear([{ date: '2025-05-14' }, { date: '2026-05-06' }], '2026-05-10')).toEqual([{ date: '2026-05-06' }])
    expect(trailingYear([{ date: '2025-05-14' }], '2026-05-20')).toHaveLength(1)
    expect(marketYield(hist, quote('a', 100, 99), '2026-12-26')).toBeCloseTo(2.5)
    expect(marketYield({ ...hist, dividends: undefined }, quote('a', 100, 99), '2026-12-26')).toBeNull()
  })
  it('Teilverkauf nach dem Ex-Tag verfälscht Rendite auf Kaufwert nicht', () => {
    const t = [buy('2025-01-02', 100, 50, on('a')), sell('2026-05-07', 60, 80, on('a')), div('2026-05-11', 250, on('a'))]
    expect(entitledShares(t, '2026-05-11', hist).toNumber()).toBe(100)
    const [r] = dividendRows(buildPositions([sec('a')], t, { A: quote('a', 100, 99) }, {}, '2026-12-26'), { A: hist }, '2026-12-26', () => true)
    expect(r!.perShare!.toNumber()).toBe(2.5); expect(r!.yieldOnCost).toBeCloseTo(5); expect(r!.marketYield).toBeCloseTo(2.5); expect(r!.gross.toNumber()).toBe(250)
  })
  it('Split wird auf heutige Stücke umgerechnet, verkaufte Aktien behalten erhaltene Dividenden', () => {
    expect(sharesBefore([buy('2025-01-02', 10, 50), split('2025-06-02', 4)], '2025-02-01').toNumber()).toBe(40)
    const t = [buy('2025-01-02', 1, 50, on('a')), div('2025-05-20', 3, { ...on('a'), tax: '1' }), sell('2025-06-02', 1, 60, on('a'))]
    const [r] = dividendRows(buildPositions([sec('a')], t, {}, {}, '2026-12-26'), {}, '2026-12-26', () => true)
    expect([r!.gross.toNumber(), r!.net.toNumber(), r!.yieldOnCost]).toEqual([3, 2, null])
  })
  it('erkennt schon gebuchte Zahlung, auch netto statt brutto', () => {
    const t = [div('2026-05-11', 100)]
    expect(similarDividend(t, { trade_date: '2026-05-13', amount: '75', fx_rate: '1' })).toBe(t[0])
    expect(similarDividend(t, { trade_date: '2026-06-11', amount: '100', fx_rate: '1' })).toBeNull()
  })
})
describe('Sparer-Pauschbetrag', () => {
  const l = buildLedger([buy('2025-01-02', 10, 100), sell('2025-02-03', 2, 300), sell('2025-03-03', 2, 50), sell('2026-01-05', 2, 60), div('2025-05-05', 200, { tax: '50' }), div('2026-05-05', 1500)])
  it('verrechnet Verkäufe untereinander, Dividenden brutto, je Jahr', () => {
    const t = taxOverview(l.trades, l.income, { ...emptyYear(2025), external: '100' })
    expect([t.gains, t.losses, t.sales, t.dividends, t.income, t.used, t.left].map(Number)).toEqual([400, 100, 300, 200, 600, 600, 400]); expect(t.pct).toBe(60)
  })
  it('Verlust mindert Dividenden nicht und erscheint getrennt; Überschreitung wird gedeckelt', () => {
    const t = taxOverview(l.trades, l.income, { ...emptyYear(2026), bank_used: '250' })
    expect([t.sales, t.openLoss, t.income, t.used, t.left, t.over, t.bankLeft].map(Number)).toEqual([0, 80, 1500, 1000, 0, 500, 750])
  })
  it('Betrag vor 2023 war 801 €', () => expect(emptyYear(2022).allowance).toBe('801'))
})
describe('Privatmodus', () => {
  afterEach(() => setPrivate(false))
  it('verbirgt Beträge und Stückzahlen, nicht Prozente und Börsenkurse', () => {
    setPrivate(true)
    for (const s of [eur(1234.5), eurSigned(-9), amount(5, 'USD'), qty(12)]) { expect(s).toContain('••••••'); expect(s).not.toMatch(/\d/) }
    expect(pct(5)).toBe('5,00\u00a0%'); expect(money(5, 'EUR')).toContain('5,00'); expect(eur(null)).toBe('–')
    setPrivate(false); expect(eur(1)).toBe('1,00\u00a0€')
  })
})
describe('Alarm', () => {
  const a: OpenAlert = { id: '1', kind: 'buy', waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, symbol: 'SAP.DE', name: 'SAP SE', currency: 'EUR', email: 'x@y.de', price_limit: 150 }
  it('Grenzen gelten einschließlich', () => { expect([reached('buy', 150, 150), reached('below', 151, 150), reached('sell', 150, 150), reached('above', 149, 150)]).toEqual([true, false, true, false]) })
  it('Mail nennt Kurs, Grenze, Zeitpunkt und Verzögerung', () => {
    const m = alertMail(a, 149.5, '2026-12-23T16:35:00Z')
    expect(m.subject).toBe('SAP.DE: Kauflimit erreicht'); for (const x of ['149,50 €', '150,00 €', '23.12.2026', '17:35', 'verzögert', 'keine Garantie']) expect(m.text).toContain(x)
  })
})
describe('Sicherung und Mini-Kurve', () => {
  it('nimmt Freibetrag und Alarme mit; alte Sicherungen bleiben lesbar', () => {
    const b = makeBackup(data([sec('a')], []), 'x', { prefs: {}, alertEmail: 'a@b.de', taxYears: [emptyYear(2026)], alerts: [{ id: '1', security_id: 'a', kind: 'above', price: '5', enabled: true, waiting: false, triggered_at: null, triggered_price: null, quote_at: null, mail_state: null, mail_error: null, created_at: '' }], lastRun: null, lastResult: null })
    expect(readBackup(JSON.parse(JSON.stringify(b))).extras!.alerts).toEqual([{ symbol: 'A', kind: 'above', price: '5', enabled: true }])
    expect(readBackup(makeBackup(data([], []), 'x')).extras).toBeUndefined()
  })
  it('30 Tage: Vergleich mit dem Kurs vor dem Stichtag, sonst keine Zahl', () => {
    expect(lastDays([['2026-11-20', 10], ['2026-12-23', 12]], 30, '2026-12-26')!.base).toBe(10)
    expect(lastDays([['2026-12-01', 10], ['2026-12-23', 12]], 30, '2026-12-26')).toBeNull()
  })
})
