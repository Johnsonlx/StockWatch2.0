import { describe, expect, it } from 'vitest'
import { buildLedger, dec, OversoldError } from '../../src/core/ledger'
import { buy, div, sell, split, tx } from './helpers'
const n = (d: { toNumber(): number }) => Number(d.toNumber().toFixed(8))

describe('Bestand und Kaufwert', () => {
  it('mehrere Käufe zu unterschiedlichen Kursen', () => {
    const l = buildLedger([buy('2026-01-01', 10, 100), buy('2026-01-02', 10, 200)])
    expect([n(l.quantity), n(l.cost)]).toEqual([20, 3000])
  })
  it('Teilverkauf verbraucht nach FIFO die ältesten Stücke', () => {
    const l = buildLedger([buy('2026-01-01', 10, 100), buy('2026-01-02', 10, 200), sell('2026-02-01', 15, 300)])
    expect(n(l.realized)).toBe(15 * 300 - (10 * 100 + 5 * 200))
    expect([n(l.quantity), n(l.cost)]).toEqual([5, 1000])
    expect(l.trades[0]!.uses.map(u => n(u.quantity))).toEqual([10, 5])
  })
  it('FIFO richtet sich nach dem Datum, nicht nach der Eingabereihenfolge', () => {
    const l = buildLedger([buy('2026-01-02', 10, 200), buy('2026-01-01', 10, 100), sell('2026-02-01', 10, 300)])
    expect(n(l.realized)).toBe(2000)
  })
  it('vollständiger Verkauf hinterlässt exakt 0, auch bei Drittelstücken', () => {
    const l = buildLedger([buy('2026-01-01', '0.333333', '33.37', { fee: '1' }), sell('2026-02-01', '0.111111', 40), sell('2026-02-02', '0.222222', 41)])
    expect(l.quantity.isZero()).toBe(true)
    expect(l.cost.isZero()).toBe(true)
    expect(l.lots).toHaveLength(0)
    const cost = l.trades.reduce((s, t) => s.add(t.cost), dec(0))
    expect(cost.toFixed(12)).toBe(dec('0.333333').mul('33.37').add(1).toFixed(12))
  })
  it('Neukauf nach Komplettverkauf startet mit neuem Kaufwert', () => {
    const l = buildLedger([buy('2026-01-01', 10, 100), sell('2026-02-01', 10, 150), buy('2026-03-01', 4, 80)])
    expect([n(l.quantity), n(l.cost), n(l.realized)]).toEqual([4, 320, 500])
  })
  it('Kauf und Verkauf am selben Tag funktionieren ohne Uhrzeit', () => {
    expect(n(buildLedger([sell('2026-01-01', 5, 110), buy('2026-01-01', 5, 100)]).realized)).toBe(50)
  })
  it('lehnt Verkäufe über Bestand ab', () => {
    expect(() => buildLedger([buy('2026-01-01', 5, 100), sell('2026-02-01', '5.0001', 100)])).toThrow(OversoldError)
    expect(() => buildLedger([buy('2026-03-01', 5, 100), sell('2026-02-01', 1, 100)])).toThrow(OversoldError)
  })
  it('rechnet dezimal genau (0,1 + 0,2 = 0,3)', () => {
    expect(buildLedger([buy('2026-01-01', '0.1', 1), buy('2026-01-01', '0.2', 1), sell('2026-01-02', '0.3', 1)]).quantity.isZero()).toBe(true)
  })
})

describe('Gebühren, Steuern, Währung', () => {
  it('Gebühren mindern den Gewinn auf beiden Seiten', () => {
    const l = buildLedger([buy('2026-01-01', 10, 100, { fee: '10' }), sell('2026-02-01', 5, 120, { fee: '4' })])
    expect(n(l.realized)).toBe(5 * 120 - 4 - (1000 + 10) / 2)
    expect(n(l.cost)).toBe(505)
    expect(n(l.fees)).toBe(14)
  })
  it('Steuern werden ausgewiesen, verändern den Gewinn aber nicht', () => {
    const l = buildLedger([buy('2026-01-01', 1, 100), sell('2026-02-01', 1, 200, { tax: '26.38' })])
    expect([n(l.realized), n(l.taxes)]).toEqual([100, 26.38])
  })
  it('jede Buchung nutzt den Währungskurs ihres eigenen Tages', () => {
    const usd = (fx_rate: string) => ({ currency: 'USD', fx_rate })
    const l = buildLedger([buy('2026-01-01', 10, 110, usd('1.1')), sell('2026-02-01', 10, 110, usd('1.0'))])
    expect(n(l.realized)).toBe(100) // reiner Währungsgewinn
  })
  it('Kauf in EUR und Verkauf in USD lassen sich mischen', () => {
    const l = buildLedger([buy('2026-01-01', 1, 100), sell('2026-02-01', 1, 120, { currency: 'USD', fx_rate: '1.2' })])
    expect(n(l.realized)).toBe(0)
  })
  it('Dividenden zählen getrennt vom Kursgewinn', () => {
    const l = buildLedger([buy('2026-01-01', 10, 100), div('2026-05-01', 22, { currency: 'USD', fx_rate: '1.1', tax: '5' })])
    expect([n(l.dividends), n(l.income[0]!.net), n(l.realized)]).toEqual([20, 15, 0])
  })
})

describe('Splits und Haltedauer', () => {
  it('4:1-Split vervierfacht Stücke, Kaufwert bleibt gleich', () => {
    const l = buildLedger([buy('2026-01-01', 10, 400), split('2026-02-01', 4), sell('2026-03-01', 20, 150)])
    expect([n(l.quantity), n(l.cost), n(l.realized)]).toEqual([20, 2000, 1000])
  })
  it('Zusammenlegung 1:10', () => {
    const l = buildLedger([buy('2026-01-01', 100, 1), split('2026-02-01', '0.1')])
    expect([n(l.quantity), n(l.cost)]).toEqual([10, 100])
  })
  it('am Split-Tag gilt der Split vor Käufen und Verkäufen', () => {
    expect(n(buildLedger([buy('2026-01-01', 1, 400), sell('2026-02-01', 4, 100), split('2026-02-01', 4)]).quantity)).toBe(0)
  })
  it('Haltedauer ist nach Stücken gewichtet', () => {
    const l = buildLedger([buy('2026-01-01', 1, 1), buy('2026-01-11', 3, 1), sell('2026-01-21', 4, 1)])
    expect(l.trades[0]!.holdingDays).toBe(13) // (20 + 3*10) / 4 = 12,5
  })
  it('Rendite ist null statt unendlich, wenn kein Kaufwert existiert', () => {
    expect(buildLedger([tx({ kind: 'buy', trade_date: '2026-01-01', quantity: '1', price: '0' }), sell('2026-01-02', 1, 5)]).trades[0]!.roi).toBeNull()
  })
})

it('Invariante: Zuflüsse = Kaufwert Restbestand + Kaufwert verkaufter Stücke (300 Zufallsläufe)', () => {
  let seed = 42
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let run = 0; run < 300; run++) {
    const txs = [], bought = []
    let held = dec(0)
    for (let d = 1; d <= 28; d++) {
      const date = `2026-01-${String(d).padStart(2, '0')}`
      if (rnd() < 0.55 || held.isZero()) {
        const q = dec((rnd() * 50 + 0.001).toFixed(4)), t = buy(date, q.toFixed(), (rnd() * 300 + 1).toFixed(3), { fee: (rnd() * 5).toFixed(2), currency: 'USD', fx_rate: (1 + rnd() / 4).toFixed(4) })
        txs.push(t); bought.push(dec(t.quantity).mul(t.price!).div(t.fx_rate).add(t.fee)); held = held.add(q)
      } else {
        const q = rnd() < 0.3 ? held : dec(held.mul(rnd()).toFixed(4))
        if (q.isZero()) continue
        txs.push(sell(date, q.toFixed(), 100)); held = held.sub(q)
      }
    }
    const l = buildLedger(txs)
    const out = l.trades.reduce((s, t) => s.add(t.cost), l.cost)
    expect(l.quantity.eq(held)).toBe(true)
    expect(out.sub(bought.reduce((s, x) => s.add(x), dec(0))).abs().lt('1e-20')).toBe(true)
  }
})
