import { describe, expect, it } from 'vitest'
import { parseEarnings } from '../../supabase/functions/market/providers'
import { forecast } from '../../src/core/dividends'
import { buildLedger } from '../../src/core/ledger'
import { buildSeries } from '../../src/core/performance'
import { yearReport } from '../../src/core/report'
import { tradeStats } from '../../src/core/stats'
import { buildPositions } from '../../src/core/valuation'
import { buy, div, hist, quote, sec, sell } from './helpers'

describe('Jahresbericht', () => {
  // Kurse zum Monatsende. 2025: Kauf 10 zu 100 (Gebühr 5). 2026: Zukauf 5 zu 120 (Gebühr 1), Verkauf 5 zu 150 (Gebühr 2, Steuer 20), Dividende 30 (Steuer 7,50).
  const closes: [string, number][] = [['2025-06-02', 100], ['2025-12-30', 110], ['2026-02-02', 120], ['2026-06-01', 150], ['2026-12-28', 160]]
  const t = [buy('2025-06-02', 10, 100, { fee: '5' }), buy('2026-02-02', 5, 120, { fee: '1' }), sell('2026-06-01', 5, 150, { fee: '2', tax: '20' }), div('2026-06-01', 30, { tax: '7.5' })]
  const l = buildLedger(t), points = buildSeries([sec()], t, { 'AAA.DE': hist(closes) }, {}, '2026-12-28').points
  const r = (year: number) => yearReport({ year, trades: l.trades, income: l.income, transactions: t, cash: [], points })
  it('Werte zu Beginn und Ende, Käufe und Verkäufe dazwischen', () => {
    // Beginn 10 x 110 = 1.100, Ende 10 x 160 = 1.600. Zufluss 601, Abfluss Verkauf 728 + Dividende 22,50 je nach Verlauf
    const x = r(2026); expect(x.start).toEqual({ date: '2025-12-30', value: 1100 }); expect(x.end).toEqual({ date: '2026-12-28', value: 1600 })
    expect(x.change).toBeCloseTo(1600 - 1100 - x.inflow + x.outflow, 9)
    expect(r(2025).start).toBeNull(); expect(r(2025).end).toEqual({ date: '2025-12-30', value: 1100 })
  })
  it('Summen gleich wie in Trades und Dividenden', () => {
    const x = r(2026), s = tradeStats(l.trades.filter(q => q.date.startsWith('2026')))
    // Erlös 750 - 2 = 748, Kaufwert 5 x 100 + 2,50 = 502,50
    expect(Number(x.stats.profit)).toBe(245.5); expect(x.stats.profit.eq(s.profit)).toBe(true); expect([Number(x.gross), Number(x.net)]).toEqual([30, 22.5])
  })
  it('Gebühren und Steuern nach Herkunft', () => { const x = r(2026); expect([x.fees.buy, x.fees.sell, x.fees.dividend, x.feeSum, x.taxes.sell, x.taxes.dividend, x.taxSum].map(Number)).toEqual([1, 2, 0, 3, 20, 7.5, 27.5]); expect(Number(r(2025).feeSum)).toBe(5) })
})

describe('Dividendenvorschau', () => {
  const s = [sec({ id: 'a', symbol: 'A', name: 'A' })], today = '2026-12-28', q = { A: quote({ symbol: 'A' }) }
  const fc = (d: [string, number][], t = [buy('2020-01-02', 10, 50, { security_id: 'a' })], o: object = {}) => forecast(buildPositions(s, t, q, {}, today), { A: hist([], { symbol: 'A', dividends: d, ...o }) }, today)
  it('Zahlungen des letzten Jahres x heutiger Bestand, ein Jahr später', () => {
    const f = fc([['2025-05-05', 1], ['2026-05-04', 1.2]]); expect(f.items.map(i => [i.date, Number(i.amount), i.perShare])).toEqual([['2027-05-04', 12, 1.2]]); expect(Number(f.total)).toBe(12)
  })
  it('Quartalszahler: vier Zahlungen, auch wenn eine fast ein Jahr zurückliegt', () => expect(fc([['2025-10-07', 9], ['2026-01-05', 1], ['2026-04-06', 1], ['2026-07-06', 1], ['2026-10-05', 1]]).items).toHaveLength(4))
  it('Jahreszahler mit vorgezogenem Termin zählt einmal', () => expect(fc([['2026-01-10', 1], ['2026-12-15', 1.1]]).items.map(i => i.date)).toEqual(['2027-12-15']))
  it('fünf Quartalstermine in 365 Tagen: der älteste fällt weg', () => expect(fc([['2025-12-29', 1], ['2026-03-30', 1], ['2026-06-29', 1], ['2026-09-28', 1], ['2026-12-28', 1]]).items).toHaveLength(4))
  it('Fremdwährung mit heutigem Kurs, Verkauftes zählt nicht', () => {
    const usd = forecast(buildPositions([sec({ id: 'a', symbol: 'A', currency: 'USD' })], [buy('2020-01-02', 10, 50, { security_id: 'a' })], { A: quote({ symbol: 'A', currency: 'USD' }) }, { USD: [['2026-12-24', 1.25]] }, today), { A: hist([], { symbol: 'A', currency: 'USD', dividends: [['2026-06-01', 1]] }) }, today)
    expect(Number(usd.total)).toBe(8); expect(fc([['2026-05-04', 1]], [buy('2020-01-02', 10, 50, { security_id: 'a' }), sell('2026-06-01', 10, 60, { security_id: 'a' })]).items).toEqual([])
  })
  it('ohne Angaben der Quelle gelten die eigenen Buchungen, sonst steht die Aktie als unbekannt da', () => {
    const own = [buy('2020-01-02', 10, 50, { security_id: 'a' }), div('2026-05-06', 15, { security_id: 'a' }), buy('2026-08-03', 10, 50, { security_id: 'a' })]
    const f = fc([], own, { dividends: undefined }); expect(f.items.map(i => [i.date, Number(i.amount), i.source])).toEqual([['2027-05-06', 30, 'own']])
    expect(fc([], undefined, { dividends: undefined }).unknown.map(p => p.security.symbol)).toEqual(['A']); expect(fc([]).unknown).toEqual([])
  })
})
it('Quartalstermine: nur das gleiche Symbol, nur gültige Tage, sortiert', () => {
  // Aufbau laut Finnhub-Dokumentation, angesehen am 28.12.2026
  const j = { earningsCalendar: [{ date: '2027-04-29', symbol: 'AAPL', hour: 'amc', quarter: 2, year: 2027 }, { date: '2027-01-28', symbol: 'AAPL', hour: '', quarter: 1, year: 2027 }, { date: '', symbol: 'AAPL' }, { date: '2027-01-20', symbol: 'AAPL.MX' }] }
  expect(parseEarnings(j, 'AAPL')).toEqual([{ date: '2027-01-28', hour: null }, { date: '2027-04-29', hour: 'amc' }]); expect(parseEarnings({}, 'AAPL')).toEqual([])
})
