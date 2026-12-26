import { describe, expect, it } from 'vitest'
import { buildPositions, fxAt, lookup, totals } from '../../src/core/valuation'
import { buy, div, quote, sec, sell } from './helpers'
const T = '2026-01-10'

describe('Bewertung', () => {
  it('trennt realisiert, Dividende und nicht realisiert', () => {
    const [p] = buildPositions([sec()], [buy('2026-01-01', 10, 100), sell('2026-01-05', 4, 150), div('2026-01-06', 12)], { 'AAA.DE': quote({ price: 120, previousClose: 110 }) }, {}, T)
    expect([p!.ledger.realized, p!.unrealized, p!.ledger.dividends, p!.total, p!.dayChange].map(Number)).toEqual([200, 120, 12, 332, 60])
    expect(Number(p!.unrealizedPct)).toBe(20)
  })
  it('Kurswährung darf von der Kaufwährung abweichen', () => {
    const [p] = buildPositions([sec({ symbol: 'AAPL', currency: 'USD' })], [buy('2026-01-01', 1, 100)], { AAPL: quote({ symbol: 'AAPL', currency: 'USD', price: 220 }) }, { USD: [['2026-01-09', 1.1]] }, T)
    expect(Number(p!.value)).toBe(200)
  })
  it('fehlender Kurs ergibt null und wird in der Summe gemeldet, nicht als 0 gezählt', () => {
    const s2 = sec({ id: 's2', symbol: 'BBB.DE' })
    const ps = buildPositions([sec(), s2], [buy('2026-01-01', 1, 100), buy('2026-01-01', 1, 500, { security_id: 's2' })], { 'AAA.DE': quote({ price: 110 }) }, {}, T)
    const t = totals(ps)
    expect(ps[1]!.value).toBeNull()
    expect([Number(t.value), Number(t.unrealized), Number(t.cost)]).toEqual([110, 10, 600])
    expect(t.missing.map(p => p.security.symbol)).toEqual(['BBB.DE'])
  })
  it('fehlender Währungskurs wird nicht durch 1:1 ersetzt', () => {
    const [p] = buildPositions([sec()], [buy('2026-01-01', 1, 100)], { 'AAA.DE': quote({ currency: 'USD' }) }, {}, T)
    expect(p!.value).toBeNull()
  })
  it('geschlossene Position zählt mit 0, behält aber ihr Ergebnis', () => {
    const [p] = buildPositions([sec()], [buy('2026-01-01', 1, 100), sell('2026-01-02', 1, 130)], {}, {}, T)
    expect([Number(p!.value), Number(p!.total)]).toEqual([0, 30])
  })
  it('Ziele: Verkaufsziel nur im Bestand, Kauflimit auch ohne', () => {
    const q = { 'AAA.DE': quote({ price: 100 }) }
    const [a] = buildPositions([sec({ sell_target: '99', buy_target: '101' })], [], q, {}, T)
    expect([a!.sellTargetHit, a!.buyTargetHit]).toEqual([false, true])
    const [b] = buildPositions([sec({ sell_target: '100' })], [buy('2026-01-01', 1, 1)], q, {}, T)
    expect(b!.sellTargetHit).toBe(true)
  })
  it('Wochenende nutzt den letzten Kurs davor, nie einen späteren', () => {
    const s: [string, number][] = [['2026-01-09', 1.1], ['2026-01-12', 1.2]]
    expect([lookup(s, '2026-01-11'), lookup(s, '2026-01-08'), fxAt({}, 'EUR', T)]).toEqual([1.1, null, 1])
  })
})
