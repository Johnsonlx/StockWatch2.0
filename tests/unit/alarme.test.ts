import { describe, expect, it } from 'vitest'
import { alertLimit, alertState, clampView, direction, panView, roundLevel, sameAlert, splitSince, zoomView } from '../../src/core/alerts'
import { ticks } from '../../src/ui/charts'
import { RANGES, windowOf } from '../../src/core/ranges'

const a = { kind: 'below' as const, price: '100', enabled: true, paused: false, triggered_at: null as string | null }
describe('Alarmstatus', () => {
  it('kennt genau vier Zustände; ausgeschaltet geht vor, pausiert gilt nie als aktiv', () => {
    expect(alertState(a)).toBe('active')
    expect(alertState({ ...a, paused: true })).toBe('paused')
    expect(alertState({ ...a, triggered_at: '2027-01-01T10:00:00Z' })).toBe('triggered')
    expect(alertState({ ...a, enabled: false, paused: true, triggered_at: '2027-01-01T10:00:00Z' })).toBe('off')
    expect(alertState({ enabled: true, triggered_at: null })).toBe('active') // Datenbank vor 5.16 kennt paused nicht
  })
  it('Richtung und Grenze: Kauflimit und Verkaufsziel kommen von der Aktie', () => {
    expect([direction('buy'), direction('below'), direction('sell'), direction('above')]).toEqual(['down', 'down', 'up', 'up'])
    const s = { buy_target: '90', sell_target: null }
    expect([alertLimit(a, s), alertLimit({ kind: 'buy', price: null }, s), alertLimit({ kind: 'sell', price: null }, s)]).toEqual(['100', '90', null])
  })
  it('erkennt denselben Alarm unabhängig von der Schreibweise, andere Richtung ist ein anderer', () => {
    expect(sameAlert(a, 'below', '100.00')).toBe(true); expect(sameAlert(a, 'above', '100')).toBe(false); expect(sameAlert(a, 'below', '100.01')).toBe(false)
  })
})
describe('Kursniveau aus dem Chart', () => {
  it('rundet auf eine griffige Zahl, nie weiter als einen halben Bildpunkt oder Cent', () => {
    for (const [min, max, px] of [[200, 250, 300], [0.01, 0.05, 226], [90_000, 110_000, 226], [3.1, 3.4, 226], [1, 4000, 226]] as const) for (let i = 0; i <= 50; i++) {
      const exact = min + ((max - min) * i) / 50, per = (max - min) / px
      expect(Math.abs(roundLevel(exact, per) - exact)).toBeLessThanOrEqual(Math.max(per / 2, exact >= 1 ? 0.005 : 0) + 1e-9)
    }
    expect(roundLevel(235.47, 0.167)).toBe(235.5); expect(roundLevel(0.1 + 0.2, 0.01)).toBe(0.3)
  })
  it('keine Bruchteile unter einem Cent bei normalen Kursen', () => { expect(roundLevel(100.12345, 0.001)).toBe(100.12) })
})
describe('Zoom und Navigation', () => {
  it('halbiert um die Mitte oder den Zeiger, bleibt im Bereich und zeigt mindestens 10 Kurse', () => {
    expect(zoomView(null, 100, 0.5)).toEqual({ from: 25, to: 74 })
    expect(zoomView(null, 100, 0.5, 1)).toEqual({ from: 50, to: 99 }); expect(zoomView(null, 100, 0.5, 0)).toEqual({ from: 0, to: 49 })
    let v = zoomView(null, 100, 0.5); for (let i = 0; i < 10; i++) v = zoomView(v, 100, 0.5); expect(v!.to - v!.from + 1).toBe(10)
  })
  it('ganz herausgezoomt ist kein Ausschnitt mehr', () => { expect(zoomView({ from: 25, to: 74 }, 100, 2)).toBeNull(); expect(zoomView(null, 100, 2)).toBeNull(); expect(zoomView(null, 8, 0.5)).toBeNull() })
  it('Verschieben behält die Breite und stoppt am Rand', () => {
    expect(panView({ from: 50, to: 69 }, 100, -0.5)).toEqual({ from: 40, to: 59 }); expect(panView({ from: 75, to: 94 }, 100, 0.5)).toEqual({ from: 80, to: 99 }); expect(panView(null, 100, 1)).toBeNull()
  })
  it('kürzt einen Ausschnitt, wenn weniger Kurse da sind', () => { expect(clampView({ from: 50, to: 120 }, 100)).toEqual({ from: 29, to: 99 }); expect(clampView({ from: 0, to: 99 }, 100)).toBeNull() })
})
describe('Aktiensplit nach dem Anlegen', () => {
  it('meldet nur Splits nach dem Anlegen und höchstens 90 Tage lang', () => {
    const s: [string, number][] = [['2026-06-01', 4], ['2026-12-01', 2]]
    expect(splitSince(s, '2026-11-01T10:00:00Z', '2027-01-01')).toBe('2026-12-01'); expect(splitSince(s, '2026-12-02T10:00:00Z', '2027-01-01')).toBeNull(); expect(splitSince(s, '2026-05-01T10:00:00Z', '2027-06-01')).toBeNull()
  })
})
it('Achse ohne Spanne hat trotzdem zwei Werte, sonst ließe sich nichts zeichnen', () => { for (const [a, b] of [[0, 0], [5, 5]] as const) expect(ticks(a, b).length).toBeGreaterThan(1) })
it('Zeitraum 3M reicht drei Monate zurück', () => {
  expect(RANGES).toContain('3M')
  expect(windowOf([['2026-09-30', 9], ['2026-10-02', 10], ['2027-01-01', 11]], '3M', '2027-01-01')!.points[0]).toEqual(['2026-09-30', 9])
})
