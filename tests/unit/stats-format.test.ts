import { describe, expect, it } from 'vitest'
import { toCsv } from '../../src/core/csv'
import { eurSigned, num, parseNumber, pctSigned, toInput } from '../../src/core/format'
import { buildLedger } from '../../src/core/ledger'
import { buckets, tradeStats } from '../../src/core/stats'
import { buy, div, sell } from './helpers'

describe('Trade-Kennzahlen', () => {
  const l = buildLedger([buy('2025-11-01', 10, 100), sell('2025-11-10', 2, 150), sell('2026-01-10', 2, 80), sell('2026-01-11', 2, 100), div('2026-02-01', 7)])
  const s = tradeStats(l.trades)
  it('Gewinnquote zählt Nullergebnisse nicht als Gewinn', () => {
    expect([s.count, s.wins, s.losses, s.even]).toEqual([3, 1, 1, 1])
    expect(s.winRate).toBeCloseTo(33.333, 2)
  })
  it('Durchschnitte, ROI, Profitfaktor', () => {
    expect([Number(s.avgWin), Number(s.avgLoss), Number(s.profit), Number(s.roi), Number(s.profitFactor)]).toEqual([100, -40, 60, 10, 2.5])
  })
  it('ohne Trades bleiben Kennzahlen leer statt 0', () => {
    const e = tradeStats([])
    expect([e.winRate, e.roi, e.avgWin, e.profitFactor, e.best]).toEqual([null, null, null, null, null])
  })
  it('Monatsreihe ist lückenlos', () => {
    const b = buckets(l.trades, l.income, 'month', '2026-03-05')
    expect(b.map(x => x.key)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02', '2026-03'])
    expect(b.map(x => Number(x.profit))).toEqual([100, 0, -40, 0, 0])
    expect(Number(b[3]!.income)).toBe(7)
    expect(buckets(l.trades, l.income, 'year', '2026-03-05').map(x => [x.key, Number(x.profit)])).toEqual([['2025', 100], ['2026', -40]])
  })
})
describe('Zahlen', () => {
  const v = (s: string) => { const r = parseNumber(s); return 'value' in r ? r.value : 'FEHLER' }
  it('liest deutsche Eingaben', () => expect(['1234,56', '1.234,56', '1234.56', ' 0,5 ', ',5', '1.234.567', '0.125', '12.5'].map(v)).toEqual(['1234.56', '1234.56', '1234.56', '0.5', '0.5', '1234567', '0.125', '12.5']))
  it('rät nicht bei mehrdeutigen oder ungültigen Eingaben', () => expect(['1.234', '', '-5', 'abc', '1e5', '1,2,3', 'NaN'].map(v)).toEqual(Array(7).fill('FEHLER')))
  it('formatiert Vorzeichen eindeutig', () => {
    expect([eurSigned(5), eurSigned(-5), eurSigned(0), eurSigned(0.001), pctSigned(null), num(-0.001)]).toEqual(['+5,00\u00a0€', '\u22125,00\u00a0€', '0,00\u00a0€', '0,00\u00a0€', '–', '0,00'])
    expect(toInput('1234.5')).toBe('1234,5')
  })
  it('CSV maskiert Trennzeichen und Formeln', () => expect(toCsv([['a;b', '=1+1', '-5,20', 3, null, 'x"y']])).toBe('\uFEFF"a;b";\'=1+1;-5,20;3;;"x""y"'))
})
