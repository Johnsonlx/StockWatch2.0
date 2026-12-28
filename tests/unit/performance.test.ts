import { describe, expect, it } from 'vitest'
import { buildSeries, gainCurve, irr, period, unbookedSplits } from '../../src/core/performance'
import { buy, div, hist, sec, sell, split } from './helpers'

describe('Zeitreihe', () => {
  it('Einzahlungen verfälschen die zeitgewichtete Rendite nicht', () => {
    const h = { 'AAA.DE': hist([['2026-01-01', 100], ['2026-01-02', 110], ['2026-01-03', 110], ['2026-01-05', 121]]) }
    const { points } = buildSeries([sec()], [buy('2026-01-01', 1, 100), buy('2026-01-03', 9, 110)], h, {}, '2026-01-05')
    const r = period(points, null)
    expect(r.ttwror).toBeCloseTo(21, 8)
    expect(r.gain).toBeCloseTo(1210 - 100 - 990, 8)
  })
  it('Kleine Position ohne Kursverlauf unterbricht den Verlauf nicht: gerechnet wird mit dem eigenen Kaufkurs', () => {
    // Von Hand: 10 × 100 = 1.000, dazu 1 Stück ohne Verlauf zu 7 €. 02.01.: 1.100 + 7, nach Split 1 zu 2 zwei Stück zu 3,50 €. Heute gilt der echte Kurs 6.
    const h = { 'AAA.DE': hist([['2026-01-01', 100], ['2026-01-02', 110], ['2026-01-05', 120]]) }, b = sec({ id: 's2', symbol: 'FONDS' })
    const r = buildSeries([sec(), b], [buy('2026-01-01', 10, 100), buy('2026-01-01', 1, 7, { security_id: 's2' }), { ...split('2026-01-02', 2), security_id: 's2' }], h, {}, '2026-01-05', { FONDS: { price: 6, currency: 'EUR' } })
    expect(r.points.map(p => [p.date, p.value])).toEqual([['2026-01-01', 1007], ['2026-01-02', 1107], ['2026-01-05', 1212]]); expect(r.missing).toEqual([]); expect(r.own).toEqual(['FONDS'])
  })
  it('Ab fünf Prozent Anteil wird nicht mit dem Kaufkurs gerechnet, der Tag fehlt sichtbar', () => {
    const h = { 'AAA.DE': hist([['2026-01-01', 100], ['2026-01-02', 110]]) }, b = sec({ id: 's2', symbol: 'FONDS' })
    const r = buildSeries([sec(), b], [buy('2026-01-01', 1, 100), buy('2026-01-02', 1, 10, { security_id: 's2' })], h, {}, '2026-01-05', { 'AAA.DE': { price: 110, currency: 'EUR' }, FONDS: { price: 10, currency: 'EUR' } })
    expect(r.points.map(p => p.date)).toEqual(['2026-01-01', '2026-01-05']); expect(r.missing).toEqual(['FONDS']); expect(r.own).toEqual([])
  })
  it('Verkauf und Dividende gelten als Abfluss, nicht als Verlust', () => {
    const h = { 'AAA.DE': hist([['2026-01-01', 100], ['2026-01-02', 100], ['2026-01-05', 90]]) }
    const { points } = buildSeries([sec()], [buy('2026-01-01', 10, 100), sell('2026-01-02', 5, 100), div('2026-01-05', 50)], h, {}, '2026-01-05')
    const r = period(points, null)
    expect(r.ttwror).toBeCloseTo(0, 8)
    expect(r.gain).toBeCloseTo(0, 8)
  })
  it('Zeitraum vergleicht mit dem Stand vor Beginn', () => {
    const h = { 'AAA.DE': hist([['2025-12-30', 100], ['2026-01-02', 110], ['2026-01-05', 99]]) }
    const { points } = buildSeries([sec()], [buy('2025-12-30', 1, 100)], h, {}, '2026-01-05')
    const r = period(points, '2026-01-01')
    expect(r.gain).toBeCloseTo(-1, 8)
    expect(r.ttwror).toBeCloseTo(-1, 8)
  })
  it('Leerlauf nach Komplettverkauf und Wiedereinstieg', () => {
    const h = { 'AAA.DE': hist([['2026-01-01', 100], ['2026-01-02', 120], ['2026-01-10', 50], ['2026-01-11', 55]]) }
    const { points } = buildSeries([sec()], [buy('2026-01-01', 1, 100), sell('2026-01-02', 1, 120), buy('2026-01-10', 10, 50)], h, {}, '2026-01-11')
    expect(period(points, null).ttwror).toBeCloseTo((1.2 * 1.1 - 1) * 100, 8)
  })
  it('Split erzeugt keinen Kurssprung', () => {
    const h = { 'AAA.DE': hist([['2026-01-01', 400], ['2026-01-02', 100]]) }
    const { points } = buildSeries([sec()], [buy('2026-01-01', 1, 400), split('2026-01-02', 4)], h, {}, '2026-01-02')
    expect(points.map(p => p.value)).toEqual([400, 400])
  })
  it('Tage ohne Kurs werden ausgelassen und gemeldet', () => {
    const r = buildSeries([sec()], [buy('2026-01-01', 1, 100)], {}, {}, '2026-01-02')
    expect(r).toEqual({ points: [], missing: ['AAA.DE'], own: [], negative: false })
  })
  it('aktueller Kurs ersetzt heute den Schlusskurs; Kaufwert stimmt mit dem Journal überein', () => {
    const h = { 'AAA.DE': hist([['2026-01-01', 100]]) }
    const { points } = buildSeries([sec()], [buy('2026-01-01', 3, 100, { fee: '3' }), sell('2026-01-02', 1, 100)], h, {}, '2026-01-02', { 'AAA.DE': { price: 105, currency: 'EUR' } })
    expect(points[1]!.value).toBe(210)
    expect(points[1]!.invested).toBeCloseTo(202, 9)
  })
})
describe('Interner Zinsfuß', () => {
  it('10 % nach genau einem Jahr', () => expect(irr([buy('2025-01-01', 1, 100)], 110, '2026-01-01')).toBeCloseTo(10, 6))
  it('unter einem Jahr wird nicht hochgerechnet', () => expect(irr([buy('2025-06-01', 1, 100)], 200, '2026-01-01')).toBeNull())
  it('gestaffelte Zahlungen ergeben Barwert 0', () => {
    const txs = [buy('2023-01-01', 10, 100), buy('2024-01-01', 5, 120), sell('2025-01-01', 5, 150)]
    const r = irr(txs, 1300, '2026-01-01')! / 100
    const y = (d: string) => (Date.parse(d) - Date.parse('2023-01-01')) / (365 * 864e5)
    expect(-1000 - 600 / (1 + r) ** y('2024-01-01') + 750 / (1 + r) ** y('2025-01-01') + 1300 / (1 + r) ** y('2026-01-01')).toBeCloseTo(0, 5)
  })
})
it('erkennt nicht gebuchte Splits nur für gehaltene Stücke', () => {
  const h = hist([], { splits: [['2026-02-01', 4], ['2020-01-01', 2]] })
  expect(unbookedSplits([buy('2026-01-01', 1, 1)], h)).toEqual([['2026-02-01', 4]])
  expect(unbookedSplits([buy('2026-01-01', 1, 1), split('2026-02-02', 4)], h)).toEqual([])
  expect(unbookedSplits([buy('2026-01-01', 1, 1), sell('2026-01-05', 1, 1)], h)).toEqual([])
})

describe('Gewinnkurve', () => {
  // Von Hand: 10 zu 100 € mit 5 € Gebühr = −5. 02.01. Kurs 110: +95. 03.01. Nachkauf 10 zu 110 € ändert nichts: +95. 05.01. Kurs 90, 5 verkauft zu 90 €, 20 € Dividende: 95 − 400 + 20 = −285
  const h = { 'AAA.DE': hist([['2026-01-01', 100], ['2026-01-02', 110], ['2026-01-03', 110], ['2026-01-05', 90]]) }
  const { points } = buildSeries([sec()], [buy('2026-01-01', 10, 100, { fee: '5' }), buy('2026-01-03', 10, 110), sell('2026-01-05', 5, 90), div('2026-01-05', 20)], h, {}, '2026-01-05')
  it('Einzahlungen und Nachkäufe sind kein Gewinn, Gebühren, Verkäufe und Dividenden zählen', () => {
    const all = period(points, null), g = gainCurve(all); expect(g.map(x => [x.date, Math.round(x.value * 100) / 100])).toEqual([['2026-01-01', -5], ['2026-01-02', 95], ['2026-01-03', 95], ['2026-01-05', -285]]); expect(g.at(-1)!.value).toBeCloseTo(all.gain, 8)
  })
  it('im Zeitraum beginnt sie bei null und endet beim Gewinn des Zeitraums', () => {
    const p = period(points, '2026-01-03'), g = gainCurve(p); expect(g[0]).toEqual({ date: '2026-01-02', value: 0 }); expect(g.at(-1)!.value).toBeCloseTo(-380, 8); expect(g.at(-1)!.value).toBeCloseTo(p.gain, 8)
  })
  it('leerer Zeitraum', () => { expect(gainCurve(period([], null))).toEqual([]) })
})
