import { describe, expect, it } from 'vitest'
import { buildLedger, changedTrades, sellable } from '../../src/core/ledger'
import type { Transaction } from '../../src/core/types'
import { buy, sell, split } from './helpers'

const usd = (fx: string, fee = '0') => ({ currency: 'USD', fx_rate: fx, fee })
/** Echte Testbuchungen des Betreibers (META, 27.12.2026), Sollwerte unabhängig nachgerechnet */
const META = [
  buy('2024-01-01', 11, '353.96', usd('1.1050', '1')), sell('2025-02-18', 6, '716.37', usd('1.0447')), buy('2025-07-16', 11, '702.91', usd('1.1602', '1')),
  sell('2026-08-04', 4, '587.94', usd('1.1515', '1')), sell('2026-12-15', 6, '657.72', usd('1.0733', '1')), sell('2026-12-27', 1, '736.89', usd('1.0695')),
]
const permute = <T,>(xs: T[]): T[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => permute([...xs.slice(0, i), ...xs.slice(i + 1)]).map(r => [x, ...r])))
const at = (trade_date: string, trade_time: string | null = null) => ({ id: 'neu', kind: 'sell' as const, trade_date, trade_time, created_at: '9999' })
const max = (txs: Transaction[], date: string, time?: string) => sellable(txs, at(date, time ?? null)).max.toNumber()

describe('Nachgetragene Verkäufe', () => {
  it('ergeben in jeder Eingabereihenfolge dasselbe wie in zeitlicher Reihenfolge', () => {
    const soll = ['2191.81', '759.68', '325.68', '83.06']
    for (const order of permute(META)) {
      const l = buildLedger(order.map((t, i) => ({ ...t, created_at: String(i).padStart(3, '0') })))
      expect(l.trades.map(t => t.profit.toFixed(2))).toEqual(soll); expect([l.quantity.toFixed(), l.cost.toFixed(2), l.realized.toFixed(2)]).toEqual(['5', '3029.72', '3360.23'])
    }
  })
  it('ändern Kaufwert und Ergebnis späterer Verkäufe, sobald andere Kauflots an der Reihe sind', () => {
    const ohne = buildLedger(META.filter(t => t.trade_date !== '2026-08-04')), mit = buildLedger(META)
    expect(changedTrades(ohne, mit).map(c => [c.date, c.before.toFixed(2), c.after.toFixed(2)])).toEqual([['2026-12-15', '1467.78', '325.68']])
  })
  it('lassen spätere Verkäufe unverändert, wenn deren Stücke weiter aus demselben Kauf stammen', () => {
    const ohne = buildLedger(META.slice(0, 4).filter(t => t.trade_date !== '2025-02-18')), mit = buildLedger(META.slice(0, 4))
    expect(changedTrades(ohne, mit)).toEqual([])
  })
})
describe('Verkaufbare Stücke zu einem Datum', () => {
  it('zieht später gebuchte Verkäufe ab', () => {
    expect(sellable(META.slice(0, 2), at('2024-03-13'))).toMatchObject({ limit: '2025-02-18' })
    const s = sellable(META.slice(0, 2), at('2024-03-13')); expect([s.held.toNumber(), s.max.toNumber()]).toEqual([11, 5])
  })
  it('jede Zahl bis zum Höchstwert ist buchbar, mehr nicht', () => {
    for (const date of ['2023-12-31', '2024-01-01', '2024-03-13', '2025-02-18', '2025-05-01', '2025-07-16', '2026-08-04', '2026-12-20', '2026-12-27']) {
      const m = max(META, date); if (m > 0) expect(() => buildLedger([...META, sell(date, m, 1, { created_at: '9999' })])).not.toThrow()
      expect(() => buildLedger([...META, sell(date, m + 1, 1, { created_at: '9999' })])).toThrow()
    }
  })
  it('ohne spätere Verkäufe gibt es keine Einschränkung', () => { const s = sellable(META, at('2026-12-27')); expect([s.held.toNumber(), s.max.toNumber(), s.limit]).toEqual([5, 5, null]) })
  it('spätere Käufe erhöhen den Wert nicht', () => { expect(max([buy('2026-01-01', 5, 1), buy('2026-03-01', 5, 1)], '2026-02-01')).toBe(5) })
  it('rechnet über Aktiensplits', () => {
    // 10 Stück, Split 2:1, dann 14 von 20 verkauft: vor dem Split bleiben 3 verkaufbar
    expect(max([buy('2026-01-01', 10, 1), split('2026-02-01', 2), sell('2026-03-01', 14, 1)], '2026-01-15')).toBe(3)
  })
  it('beachtet die Uhrzeit am selben Tag', () => {
    const x = [buy('2026-01-01', 10, 1), sell('2026-01-02', 4, 1, { trade_time: '15:00' })]
    expect(sellable(x, at('2026-01-02', '09:00'))).toMatchObject({ limit: '2026-01-02' }); expect(max(x, '2026-01-02', '09:00')).toBe(6); expect(max(x, '2026-01-02', '16:00')).toBe(6)
  })
})
