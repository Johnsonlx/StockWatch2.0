import { describe, expect, it } from 'vitest'
import { parseFinnhubQuote, parseFx, parseSearch, parseYahooChart } from '../../supabase/functions/market/providers'
const at = (iso: string) => Date.parse(iso) / 1000
const chart = (meta: object, days: [string, number | null][], splits?: object) => ({ chart: { result: [{ meta: { symbol: 'X', currency: 'USD', gmtoffset: -18000, regularMarketPrice: 50, regularMarketTime: at('2026-01-07T21:00:00Z'), ...meta }, timestamp: days.map(d => at(d[0] + 'T14:30:00Z')), indicators: { quote: [{ close: days.map(d => d[1]) }] }, events: splits ? { splits } : undefined }] } })

describe('Yahoo', () => {
  it('Vortagesschluss ist der letzte Handelstag vor dem Kurstag, nicht chartPreviousClose', () => {
    const q = parseYahooChart(chart({ chartPreviousClose: 10 }, [['2026-01-05', 47], ['2026-01-06', 48], ['2026-01-07', 50]]), 'X')
    expect([q.price, q.previousClose, q.asOf]).toEqual([50, 48, '2026-01-07T21:00:00.000Z'])
  })
  it('überspringt Lücken', () => expect(parseYahooChart(chart({}, [['2026-01-05', 47], ['2026-01-06', null], ['2026-01-07', 50]]), 'X').previousClose).toBe(47))
  it('Pence werden zu Pfund', () => {
    const q = parseYahooChart(chart({ currency: 'GBp', regularMarketPrice: 7250 }, [['2026-01-06', 7200]]), 'X')
    expect([q.currency, q.price, q.previousClose]).toEqual(['GBP', 72.5, 72])
  })
  it('macht nachträgliche Split-Bereinigung rückgängig', () => {
    const q = parseYahooChart(chart({}, [['2026-01-05', 12], ['2026-01-06', 12.5], ['2026-01-07', 13]], { a: { date: at('2026-01-07T14:30:00Z'), numerator: 4, denominator: 1 } }), 'X')
    expect(q.closes).toEqual([['2026-01-05', 48], ['2026-01-06', 50], ['2026-01-07', 13]])
    expect(q.splits).toEqual([['2026-01-07', 4]])
    expect(q.previousClose).toBe(12.5) // Tagesänderung am Split-Tag bleibt vergleichbar
  })
  it.each([[{}], [{ chart: { result: null, error: { code: 'Not Found' } } }], [chart({ regularMarketPrice: 0 }, [])], [chart({ symbol: 'Y' }, [])]])('wirft bei unbrauchbarer Antwort', j => expect(() => parseYahooChart(j, 'X')).toThrow())
})
it('Finnhub: c = 0 bedeutet unbekanntes Symbol, nicht Kurs 0', () => {
  expect(() => parseFinnhubQuote({ c: 0, pc: 0, t: 0 }, 'X')).toThrow()
  expect(parseFinnhubQuote({ c: 5, pc: 4, t: 1 }, 'X').previousClose).toBe(4)
})
it('Frankfurter-Zeitreihe (Struktur der echten Antwort vom 23.12.2026)', () => {
  expect(parseFx({ amount: 1.0, base: 'EUR', start_date: '2023-12-29', end_date: '2026-12-22', rates: { '2024-01-02': { USD: 1.0956 }, '2023-12-29': { USD: 1.105 } } }, 'USD')).toEqual([['2023-12-29', 1.105], ['2024-01-02', 1.0956]])
  expect(() => parseFx({ base: 'EUR', rates: {} }, 'USD')).toThrow()
})
it('Suche filtert Unbrauchbares', () => {
  expect(parseSearch({ quotes: [{ symbol: 'SAP.DE', longname: 'SAP SE', exchDisp: 'XETRA', typeDisp: 'Equity', quoteType: 'EQUITY' }, { symbol: '<b>', quoteType: 'EQUITY' }, { symbol: 'ES=F', quoteType: 'FUTURE' }] })).toEqual([{ symbol: 'SAP.DE', name: 'SAP SE', exchange: 'XETRA', type: 'Equity' }])
  expect(parseSearch(null)).toEqual([])
})
