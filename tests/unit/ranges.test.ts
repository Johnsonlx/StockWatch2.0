import { describe, expect, it } from 'vitest'
import { change, monthsBefore, windowOf } from '../../src/core/ranges'
import { parseYahooIntraday } from '../../supabase/functions/market/providers'

describe('Zeiträume', () => {
  const closes: [string, number][] = [['2025-01-02', 50], ['2025-11-25', 80], ['2025-11-28', 100], ['2025-12-01', 90], ['2025-12-26', 120]]
  it('Stichtag am Monatsende und über den Jahreswechsel', () => {
    expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28')
    expect(monthsBefore('2026-01-15', 1)).toBe('2025-12-15')
    expect(monthsBefore('2026-12-26', 60)).toBe('2021-12-26')
  })
  it('vergleicht mit dem letzten Schlusskurs am oder vor dem Stichtag', () => {
    const w = windowOf(closes, '1M', '2025-12-30')! // Stichtag 30.11. ist ein Sonntag
    expect(w.base).toBe(100)
    expect(change(w)).toBeCloseTo(20)
  })
  it('keine Zahl, wenn die Historie zu kurz ist', () => expect(windowOf(closes, '3J', '2025-12-26')).toBeNull())
  it('Max rechnet ab dem ersten Kurs', () => expect(change(windowOf(closes, 'Max', '2025-12-26')!)).toBeCloseTo(140))
})
describe('Yahoo Tagesverlauf', () => {
  const json = { chart: { result: [{ meta: { symbol: 'X', currency: 'GBp', chartPreviousClose: 7000 }, timestamp: [1767000000, 1767000300, 1767000600], indicators: { quote: [{ close: [7100, null, 7200] }] } }] } }
  it('rechnet Pence um, überspringt Lücken und liefert den Vergleichskurs', () => {
    const r = parseYahooIntraday(json, 'X')
    expect(r.currency).toBe('GBP'); expect(r.previous).toBe(70); expect(r.points.map(p => p[1])).toEqual([71, 72])
  })
  it('wirft ohne Punkte', () => expect(() => parseYahooIntraday({ chart: { result: [{ meta: { symbol: 'X', currency: 'USD' } }] } }, 'X')).toThrow())
})
