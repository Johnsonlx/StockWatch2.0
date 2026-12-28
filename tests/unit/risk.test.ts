import { describe, expect, it } from 'vitest'
import { buildSeries, period, type DayPoint } from '../../src/core/performance'
import { risk } from '../../src/core/risk'
import { buy, hist, sec } from './helpers'

const P = (date: string, index: number, o: Partial<DayPoint> = {}): DayPoint => ({ date, index, value: index * 1000, invested: 1000, inflow: 0, outflow: 0, ...o })
/** fortlaufende Werktage ab `start` */
const days = (start: string, n: number) => { const out: string[] = []; for (let t = Date.parse(start); out.length < n; t += 86_400_000) if (new Date(t).getUTCDay() % 6) out.push(new Date(t).toISOString().slice(0, 10)); return out }
const line = (start: string, index: number[]) => days(start, index.length).map((d, i) => P(d, index[i]!))

describe('Größter Rückgang', () => {
  // Von Hand: Hoch 1,20, Tief 0,90, also 0,90 / 1,20 - 1 = -25 %. Erholt, sobald 1,20 wieder erreicht ist.
  const flat = Array<number>(20).fill(1)
  const tail = [1.2, 1.08, 0.9, 1.1, 1.21, 1.15]
  const pts = line('2026-01-05', [...flat, ...tail]), d = pts.map(p => p.date)
  it('mit Hoch, Tief und Tag der Erholung', () => expect(risk(pts).drawdown).toEqual({ pct: expect.closeTo(-25, 9), peak: d[20], low: d[22], recovered: d[24] }))
  it('noch nicht erholt', () => expect(risk(pts.slice(0, 24)).drawdown).toEqual({ pct: expect.closeTo(-25, 9), peak: d[20], low: d[22], recovered: null }))
  it('nur gestiegen: kein Rückgang', () => expect(risk(line('2026-01-05', Array.from({ length: 25 }, (_, i) => 1 + i / 100))).drawdown).toEqual({ pct: 0, peak: null, low: null, recovered: null }))
  it('nur der gewählte Zeitraum zählt', () => expect(risk(period(pts, d[23]!).points).drawdown).toBeNull())
})

describe('Schwankung pro Jahr', () => {
  // 20 Tage abwechselnd +1 % und -1 %: Mittel 0, Varianz 20 x 0,0001 / 19, Wurzel 0,0102598, mal Wurzel(252) = 16,287 %
  const make = (n: number) => { let x = 1; return [1, ...Array.from({ length: n }, (_, i) => (x *= i % 2 ? 0.99 : 1.01))] }
  it('aus Tagesrenditen', () => expect(risk(line('2026-01-05', make(20))).volatility).toBeCloseTo(16.287, 3))
  it('unter 20 Handelstagen nicht genug Daten', () => expect(risk(line('2026-01-05', make(19)))).toMatchObject({ volatility: null, drawdown: null, days: 19 }))
  it('Wochenenden und Tage ohne Bestand drücken den Wert nicht', () => {
    const pts = line('2026-01-05', make(20)), end = pts.at(-1)!
    const sat = P('2026-01-10', pts[4]!.index), empty = days('2026-02-03', 30).map((d, i) => P(d, end.index, { value: 0, outflow: i ? 0 : end.value }))
    expect(risk([...pts, sat].sort((a, b) => (a.date < b.date ? -1 : 1))).volatility).toBeCloseTo(16.287, 3)
    expect(risk([...pts, ...empty]).days).toBe(21) // der Verkaufstag zählt noch
  })
})

describe('Bester und schlechtester Monat', () => {
  // Von Hand: Januar 1,10 / 1,00 = +10 %, Februar 0,99 / 1,10 = -10 %, März 1,0395 / 0,99 = +5 %. April läuft noch.
  const pts = [P('2025-12-15', 0.9), P('2025-12-31', 1), P('2026-01-15', 1.3), P('2026-01-30', 1.1), P('2026-02-27', 0.99), P('2026-03-31', 1.0395), P('2026-04-10', 5)]
  it('nur volle Kalendermonate', () => expect(risk(pts)).toMatchObject({ months: 3, best: { month: '2026-01', pct: expect.closeTo(10, 9) }, worst: { month: '2026-02', pct: expect.closeTo(-10, 9) } }))
  it('erst ab zwei vollen Monaten', () => expect(risk(pts.slice(0, 5))).toMatchObject({ months: 1, best: null, worst: null }))
})

it('Einzahlungen verändern die Kennzahlen nicht', () => {
  // Kurs 100, dann 90, dann 100. Am Tag des Tiefs wird zusätzlich zum Schlusskurs gekauft, der Depotwert steigt also trotz Rückgang.
  const ds = days('2026-01-05', 30), closes = ds.map((d, i): [string, number] => [d, i === 25 ? 90 : 100]), last = ds.at(-1)!
  const run = (txs: Parameters<typeof buildSeries>[1]) => risk(buildSeries([sec()], txs, { 'AAA.DE': hist(closes) }, {}, last).points)
  const one = run([buy(ds[0]!, 10, 100)]), two = run([buy(ds[0]!, 10, 100), buy(ds[25]!, 1000, 90)])
  expect(one.drawdown).toEqual({ pct: expect.closeTo(-10, 9), peak: ds[24], low: ds[25], recovered: ds[26] })
  // Der Zukauf zählt am Kauftag mit: (90 x 10 + 90 x 1000) / (100 x 10 + 90 x 1000) - 1 = -0,1099 %, danach +11,11 %.
  expect(two.drawdown!.pct).toBeCloseTo(-0.10989, 4)
})
