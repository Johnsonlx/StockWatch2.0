import { describe, expect, it } from 'vitest'
import { dec } from '../../src/core/ledger'
import { distribute, targetRows, targetSum } from '../../src/core/targets'
import { buildPositions } from '../../src/core/valuation'
import { buy, quote, sec } from './helpers'

/** Werte: A 6.000, B 3.000, C 1.000; Ziele 50, 30, 20 % */
const rows = (weights: (string | null)[] = ['50', '30', '20'], values = [6000, 3000, 1000], prices = [100, 40, 300]) =>
  values.map((v, i) => ({ id: 'ABC'[i]!, value: dec(v), price: dec(prices[i]!), target: weights[i] == null ? null : dec(weights[i]!) }))
const buys = (r: ReturnType<typeof distribute>) => Object.fromEntries(r.buys.map(b => [b.id, Number(b.amount)]))

describe('Betrag verteilen, ohne Verkäufe', () => {
  // Von Hand: neue Summe 11.000, Soll 5.500 / 3.300 / 2.200, es fehlen 0 / 300 / 1.200, zusammen 1.500.
  // Beide Lücken werden um denselben Betrag gekürzt, bis 1.000 herauskommt: 250. Also B 50 und C 950.
  it('kürzt alle Lücken um denselben Betrag', () => {
    const r = distribute(rows(), dec(1000), false)
    expect(buys(r)).toEqual({ B: 50, C: 950 }); expect(Number(r.rest)).toBe(0)
    expect(r.after.A).toBeCloseTo(54.5455, 3); expect(r.after.B).toBeCloseTo(27.7273, 3); expect(r.after.C).toBeCloseTo(17.7273, 3)
  })
  // Summe 10.500, Soll 5.250 / 3.150 / 2.100, Lücken 150 und 1.100: Kürzung 600, B fällt ganz heraus.
  it('kleiner Betrag geht ganz in die größte Lücke', () => expect(buys(distribute(rows(), dec(500), false))).toEqual({ C: 500 }))
  it('genug Geld: alle Ziele werden genau erreicht', () => {
    // 2.000 sind nötig, damit A mit 6.000 genau die Hälfte ist.
    const r = distribute(rows(), dec(2000), false)
    expect(buys(r)).toEqual({ B: 600, C: 1400 }); expect(r.after.A).toBeCloseTo(50, 9); expect(r.after.C).toBeCloseTo(20, 9)
  })
  it('ganze Stücke: B 2 zu 40, C 3 zu 300, 20 bleiben übrig', () => {
    const r = distribute(rows(), dec(1000), true)
    expect(buys(r)).toEqual({ B: 80, C: 900 }); expect(r.buys.map(b => Number(b.quantity))).toEqual([2, 3]); expect(Number(r.rest)).toBe(20)
  })
  it('ohne Ziel gibt es kein Geld, der Rest wird genannt', () => {
    // A und B je 1.000, nur A hat 50 %: Soll 1.050 bei neuer Summe 2.100.
    const r = distribute(rows(['50', null], [1000, 1000]), dec(100), false)
    expect(buys(r)).toEqual({ A: 50 }); expect(Number(r.rest)).toBe(50); expect(r.after.A).toBeCloseTo(50, 9)
  })
  it('neue Aktie ohne Bestand; Cent gehen genau auf', () => {
    const r = distribute(rows(['33.33', '33.33', '33.34'], [0, 0, 0], [7, 7, 7]), dec(100), false)
    expect(r.buys.reduce((s, b) => s.add(b.amount), dec(0)).toString()).toBe('100')
  })
  it('300 Zufallsläufe: nie negativ, nie mehr als der Betrag, nie weiter vom Ziel weg als ohne Verteilung nach Zielanteilen', () => {
    let seed = 3; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let k = 0; k < 300; k++) {
      const w = [rnd(), rnd(), rnd()], sum = w[0]! + w[1]! + w[2]!, t = [0, 1].map(i => Math.floor((w[i]! / sum) * 100)), list = rows([...t.map(String), String(100 - t[0]! - t[1]!)], [rnd() * 9000, rnd() * 9000, rnd() * 9000].map(x => Math.round(x)), [1 + rnd() * 400, 1 + rnd() * 400, 1 + rnd() * 400]), A = Math.round(1 + rnd() * 5000)
      const total = list.reduce((s, r) => s + Number(r.value), 0) + A, miss = (x: Record<string, number>) => list.reduce((s, r) => s + (Number(r.value) + (x[r.id] ?? 0) - (Number(r.target) / 100) * total) ** 2, 0)
      for (const whole of [false, true]) { const r = distribute(list, dec(A), whole), b = buys(r), used = Object.values(b).reduce((s, x) => s + x, 0); expect(Object.values(b).every(x => x > 0)).toBe(true); expect(used + Number(r.rest)).toBeCloseTo(A, 6); expect(Number(r.rest)).toBeGreaterThanOrEqual(0) }
      expect(miss(buys(distribute(list, dec(A), false)))).toBeLessThanOrEqual(miss(Object.fromEntries(list.map(r => [r.id, (Number(r.target) / 100) * A]))) + 1)
    }
  })
})

describe('Abweichung', () => {
  const s = [sec({ id: 'a', symbol: 'A', name: 'A', target_weight: '50' }), sec({ id: 'b', symbol: 'B', name: 'B' }), sec({ id: 'c', symbol: 'C', name: 'C', target_weight: '10' }), sec({ id: 'd', symbol: 'D', name: 'D' })]
  const t = [buy('2026-01-02', 6, 90, { security_id: 'a' }), buy('2026-01-02', 4, 90, { security_id: 'b' })]
  const p = buildPositions(s, t, Object.fromEntries(['A', 'B', 'C', 'D'].map(x => [x, quote({ symbol: x })])), {}, '2026-01-10')
  it('in Prozentpunkten; auch für beobachtete Aktien mit Ziel, nicht für andere ohne Bestand', () => {
    const r = targetRows(p)!
    expect(r.map(x => [x.position.security.symbol, x.share, x.diff])).toEqual([['A', 60, 10], ['B', 40, null], ['C', 0, -10]])
    expect(Number(targetSum(s))).toBe(60)
  })
  it('fehlt ein Kurs, wird nichts gerechnet', () => expect(targetRows(buildPositions(s, t, { A: quote({ symbol: 'A' }) }, {}, '2026-01-10'))).toBeNull())
})
