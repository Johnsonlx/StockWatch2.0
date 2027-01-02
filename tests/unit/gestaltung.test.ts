import { describe, expect, it } from 'vitest'
import { nearest } from '../../src/core/alerts'
import { headline, NEUTRAL } from '../../src/core/headline'
import type { DayPoint } from '../../src/core/performance'
import { yearSpan } from '../../src/core/ranges'
import { monthTable } from '../../src/core/risk'

describe('Satz auf dem Dashboard', () => {
  const s = [{ name: 'SAP', gain: 300 }, { name: 'BMW', gain: -50 }]
  it('nennt Ergebnis und die Aktie mit dem größten Beitrag', () => {
    expect(headline({ gain: 250, pct: 5, shares: s, hidden: false })).toBe('250 Euro im Plus, SAP trägt am meisten')
    expect(headline({ gain: -1250.4, pct: -5, shares: [{ name: 'SAP', gain: 3 }, { name: 'BMW', gain: -1253.4 }], hidden: false })).toBe('1.250 Euro im Minus, BMW belastet am meisten')
    expect(headline({ gain: 250, pct: 5, shares: [s[0]!], hidden: false })).toBe('250 Euro im Plus')
  })
  it('behauptet nichts, solange Kurse oder ein Split fehlen', () => expect(headline({ gain: null, pct: 5, shares: s, hidden: false })).toBe(NEUTRAL))
  it('zeigt mit ausgeblendeten Beträgen nur Prozent', () => {
    expect(headline({ gain: 250, pct: 12.4, shares: s, hidden: true })).toBe('Deine Aktien liegen 12 Prozent im Plus'); expect(headline({ gain: 250, pct: null, shares: s, hidden: true })).toBe(NEUTRAL)
    expect(headline({ gain: 250, pct: -0.2, shares: s, hidden: true })).toBe('Deine Aktien stehen etwa beim Kaufwert')
  })
  it('null bleibt null; Zinsen allein erklären keine Aktie', () => { expect(headline({ gain: 0.2, pct: 0, shares: s, hidden: false })).toContain('bei null'); expect(headline({ gain: 20, pct: 0, shares: [{ name: 'A', gain: -5 }, { name: 'B', gain: -1 }], hidden: false })).toBe('20 Euro im Plus') })
})
describe('Jahrestief bis Jahreshoch', () => {
  it('nur die letzten zwölf Monate zählen, der letzte Kurs steht dazwischen', () => expect(yearSpan([['2025-06-01', 500], ['2026-01-01', 100], ['2026-06-01', 200], ['2026-12-31', 125]], '2027-01-01')).toEqual({ low: 100, high: 200, now: 125, at: 25, since: null }))
  it('kürzere Historie nennt ihren ersten Tag', () => expect(yearSpan([['2026-11-01', 10], ['2026-12-31', 10]], '2027-01-01')).toEqual({ low: 10, high: 10, now: 10, at: 50, since: '2026-11-01' }))
  it('ein einzelner Kurs reicht nicht', () => expect(yearSpan([['2026-12-31', 10]], '2027-01-01')).toBeNull())
})
describe('Alarme nach Abstand', () => {
  const a = (id: string, price: string, o: object = {}) => ({ id, security_id: 's', kind: 'below' as const, price, enabled: true, paused: false, triggered_at: null, ...o })
  const of = (stale: boolean, currency = 'EUR') => () => ({ security: { buy_target: null, sell_target: null, currency: 'EUR' }, quote: { price: 100, currency, stale } })
  it('nur aktive, der nächste zuerst', () => expect(nearest([a('1', '50'), a('2', '95'), a('3', '99', { paused: true }), a('4', '110', { kind: 'above' })], of(false)).map(x => [x.alert.id, Math.round(x.gap)])).toEqual([['2', -5], ['4', 10], ['1', -50]]))
  it('veralteter Kurs oder andere Währung: nicht dabei', () => { expect(nearest([a('1', '50')], of(true))).toEqual([]); expect(nearest([a('1', '50')], of(false, 'USD'))).toEqual([]) })
})
describe('Monatstabelle', () => {
  const p = (date: string, index: number, value = 1): DayPoint => ({ date, index, value, invested: 1, inflow: 0, outflow: 0 })
  it('je Monat vom Ende des Vormonats, Jahr verkettet, angefangene Monate gekennzeichnet', () => {
    const t = monthTable([p('2026-11-10', 1), p('2026-11-30', 1.1), p('2026-12-31', 1.21), p('2027-01-04', 1.089)])
    expect(t.map(y => y.year)).toEqual(['2027', '2026'])
    expect(t[1]!.months.slice(0, 10)).toEqual(Array(10).fill(null)); expect(t[1]!.months[10]).toEqual({ pct: expect.closeTo(10, 9), part: true }); expect(t[1]!.months[11]).toEqual({ pct: expect.closeTo(10, 9), part: false }); expect(t[1]!.pct).toBeCloseTo(21, 9)
    expect(t[0]!.months[0]).toEqual({ pct: expect.closeTo(-10, 9), part: true }); expect(t[0]!.pct).toBeCloseTo(-10, 9)
  })
  it('Monat ohne einen Handelstag bleibt leer, Monat ohne Bestand auch', () => {
    const t = monthTable([p('2026-01-30', 1), p('2026-03-31', 1.2), p('2026-04-30', 1.2, 0), p('2026-05-29', 1.2, 0)])
    expect(t[0]!.months[1]).toBeNull(); expect(t[0]!.months[4]).toBeNull(); expect(t[0]!.months[2]!.pct).toBeCloseTo(20, 9)
  })
  it('ohne Werte leer', () => expect(monthTable([])).toEqual([]))
})
