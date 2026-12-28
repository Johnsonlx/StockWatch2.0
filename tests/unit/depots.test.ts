import { describe, expect, it } from 'vitest'
import { cashLines, cashSummary, type Book } from '../../src/core/cash'
import { sharesBefore } from '../../src/core/dividends'
import { buildLedger, change, sellable } from '../../src/core/ledger'
import { buildSeries, irr, period, unbookedSplits } from '../../src/core/performance'
import { taxYears } from '../../src/core/tax'
import type { CashEntry, CashKind, DepotInfo, Transaction } from '../../src/core/types'
import { buildPositions } from '../../src/core/valuation'
import { buy, div, hist, move, quote, sec, sell, split } from './helpers'

const A = { depot_id: 'd1' }, B = { depot_id: 'd2' }
const f = (x: { toFixed(n: number): string }) => x.toFixed(2)
const depot = (id: string, cash_since: string | null = null): DepotInfo => ({ id, name: id, is_main: id === 'd1', archived: false, cash_since, import_ref: null, created_at: '' })
let n = 0
const cash = (kind: CashKind, entry_date: string, amount: number, o: Partial<CashEntry> = {}): CashEntry => ({ id: `c${++n}`, depot_id: 'd1', kind, entry_date, amount: String(amount), tax: '0', note: '', import_ref: null, created_at: String(n).padStart(5, '0'), ...o })

describe('Mehrere Depots', () => {
  // Von Hand: Verkauf in B trifft nur den Kauf in B. 5*150 - 5*120 = 150. Über alle Depots gerechnet wären es 5*150 - 5*100 = 250.
  const txs = [buy('2026-01-02', 10, 100, A), buy('2026-01-03', 10, 120, B), sell('2026-02-02', 5, 150, B)]
  it('FIFO gilt je Depot; die Summe der Depots ergibt das Ganze', () => {
    const all = buildLedger(txs), a = buildLedger(txs, 'd1'), b = buildLedger(txs, 'd2')
    expect(f(all.realized)).toBe('150.00'); expect([a.trades.length, b.trades.length]).toEqual([0, 1])
    expect([f(a.quantity), f(a.cost), f(b.quantity), f(b.cost)]).toEqual(['10.00', '1000.00', '5.00', '600.00'])
    expect(f(all.cost)).toBe('1600.00')
  })
  it('verkauft in einem Depot nie Stücke des anderen', () => {
    expect(() => buildLedger([...txs, sell('2026-02-03', 6, 150, B)])).toThrow('vorhanden waren nur 5')
    expect(sellable(txs, { id: 'x', kind: 'sell', trade_date: '2026-03-01', trade_time: null, created_at: '9' }, 'd2').max.toFixed()).toBe('5')
    expect(sellable(txs, { id: 'x', kind: 'sell', trade_date: '2026-03-01', trade_time: null, created_at: '9' }, 'd1').max.toFixed()).toBe('10')
  })
  it('ein Split gilt für die Stücke in allen Depots', () => {
    const l = [...txs, split('2026-03-02', 4)]; expect([buildLedger(l, 'd1').quantity.toFixed(), buildLedger(l, 'd2').quantity.toFixed()]).toEqual(['40', '20'])
    expect(unbookedSplits(txs, hist([], { splits: [['2026-03-02', 4]] }))).toHaveLength(1)
  })
  it('ein Depot: jedes Ergebnis exakt wie ohne Depots, 300 Zufallsläufe', () => {
    let seed = 11; const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let k = 0; k < 300; k++) {
      const l: Transaction[] = []; let q = 0
      for (let i = 0; i < 12; i++) { const d = `2026-0${1 + Math.floor(i / 2)}-1${i % 2}`; if (q > 0 && r() < 0.45) { const s = Math.ceil(r() * q); q -= s; l.push(sell(d, s, (50 + r() * 100).toFixed(3))) } else { const b = Math.ceil(r() * 20); q += b; l.push(buy(d, b, (50 + r() * 100).toFixed(3), { fee: '1' })) } }
      const all = buildLedger(l), one = buildLedger(l, 'd1')
      expect(one.realized.eq(all.realized) && one.cost.eq(all.cost) && one.quantity.eq(q)).toBe(true)
    }
  })
})

describe('Depotübertrag', () => {
  // Von Hand: 10 zu 100 und 10 zu 120 in A, 15 gehen nach B: 10 zu 100 und 5 zu 120, Kaufwert 1.600. In A bleiben 5 zu 120 = 600.
  const txs = [buy('2026-01-02', 10, 100, A), buy('2026-01-05', 10, 120, A), move('2026-02-02', 15, 'd1', 'd2')]
  it('nimmt die ältesten Stücke mit Kaufdatum und Kaufwert mit und ist kein Verkauf', () => {
    const a = buildLedger(txs, 'd1'), b = buildLedger(txs, 'd2'), all = buildLedger(txs)
    expect([f(a.cost), f(b.cost), f(all.cost), all.trades.length, f(all.realized)]).toEqual(['600.00', '1600.00', '2200.00', 0, '0.00'])
    expect(b.lots.map(l => [l.date, l.quantity.toFixed(), f(l.cost)])).toEqual([['2026-01-02', '10', '1000.00'], ['2026-01-05', '5', '600.00']])
    expect(b.moves[0]!.uses).toHaveLength(2)
  })
  it('übertragene Stücke reihen sich nach Kaufdatum ein', () => {
    const l = [buy('2026-01-02', 5, 100, A), buy('2026-01-20', 5, 200, B), move('2026-02-02', 5, 'd1', 'd2'), sell('2026-03-02', 5, 210, B)]
    expect(f(buildLedger(l).realized)).toBe('550.00'); expect(buildLedger(l).trades[0]!.holdingDays).toBe(59)
  })
  it('hin und zurück ergibt den alten Stand', () => {
    const l = buildLedger([...txs, move('2026-02-03', 15, 'd2', 'd1')], 'd1')
    expect(l.lots.map(x => [x.date, x.quantity.toFixed(), f(x.cost)])).toEqual([['2026-01-02', '10', '1000.00'], ['2026-01-05', '10', '1200.00']])
  })
  it('am selben Tag: kaufen, übertragen, im neuen Depot verkaufen', () => {
    expect(f(buildLedger([sell('2026-01-02', 3, 110, B), move('2026-01-02', 3, 'd1', 'd2'), buy('2026-01-02', 3, 100, A)]).realized)).toBe('30.00')
  })
  it('mehr als vorhanden geht nicht; spätere Überträge begrenzen Nachträge', () => {
    expect(() => buildLedger([...txs, move('2026-02-03', 6, 'd1', 'd2')])).toThrow('vorhanden waren nur 5')
    const s = sellable(txs, { id: 'x', kind: 'sell', trade_date: '2026-01-10', trade_time: null, created_at: '9' }, 'd1'); expect([s.held.toFixed(), s.max.toFixed(), s.limit]).toEqual(['20', '5', '2026-02-02'])
  })
  it('Bestand am Stichtag je Depot', () => {
    expect([sharesBefore(txs, '2026-03-01', 'd1'), sharesBefore(txs, '2026-03-01', 'd2'), sharesBefore(txs, '2026-03-01')].map(x => x.toFixed())).toEqual(['5', '15', '20'])
    expect(change(txs[2]!, null).toFixed()).toBe('0')
  })
  it('Bewertung je Depot', () => {
    const p = (d: string | null) => buildPositions([sec()], txs, { 'AAA.DE': quote({ price: 130 }) }, {}, '2026-03-01', d)[0]!
    expect([p('d1'), p('d2'), p(null)].map(x => f(x.value!))).toEqual(['650.00', '1950.00', '2600.00']); expect(p('d1').transactions).toHaveLength(3); expect(p('d2').transactions).toHaveLength(1)
  })
  it('Rendite: für alle Depots ohne Wirkung, für ein Depot Zufluss zum Marktwert', () => {
    const h = { 'AAA.DE': hist([['2026-01-02', 100], ['2026-01-05', 120], ['2026-02-02', 150], ['2026-03-02', 165]]) }, d = [depot('d1'), depot('d2')]
    const s = (x: string | null) => period(buildSeries([sec()], txs, h, {}, '2026-03-02', {}, { depots: d, cash: [], depot: x }).points, null)
    const ohne = period(buildSeries([sec()], txs.slice(0, 2), h, {}, '2026-03-02').points, null)
    expect(s(null).ttwror).toBeCloseTo(ohne.ttwror, 10); expect(s(null).gain).toBeCloseTo(ohne.gain, 8)
    // B startet mit 15*150 = 2.250 und steht bei 15*165 = 2.475: +225, +10 %
    expect(s('d2').gain).toBeCloseTo(225, 8); expect(s('d2').ttwror).toBeCloseTo(10, 8)
    expect(s('d1').gain + s('d2').gain).toBeCloseTo(s(null).gain, 8)
  })
})

describe('Verrechnungskonto', () => {
  const on = [depot('d1', '2026-01-01')]
  // Von Hand: 2.000 ein, Kauf 10*100+5 = 1.005 -> 995. Verkauf 4*120-1-10 Steuer = 469 -> 1.464. Dividende 20-5 = 15 -> 1.479.
  // Zinsen 10-2 = 8 -> 1.487. Gebühr 3 -> 1.484. Auszahlung 500 -> 984.
  const txs = [buy('2026-01-02', 10, 100, { fee: '5' }), sell('2026-02-02', 4, 120, { fee: '1', tax: '10' }), div('2026-02-10', 20, { tax: '5' })]
  const entries = [cash('deposit', '2026-01-02', 2000), cash('interest', '2026-03-01', 10, { tax: '2' }), cash('fee', '2026-03-02', 3), cash('withdrawal', '2026-03-03', 500)]
  it('Kontoauszug mit laufendem Stand', () => {
    expect(cashLines(on[0]!, txs, entries).map(l => f(l.balance))).toEqual(['2000.00', '995.00', '1464.00', '1479.00', '1487.00', '1484.00', '984.00'])
    const s = cashSummary(txs, { depots: on, cash: entries, depot: null }); expect([s.on, f(s.balance), f(s.interest), f(s.fees)]).toEqual([true, '984.00', '10.00', '3.00'])
  })
  it('ausgeschaltet und vor dem Starttag ohne Wirkung', () => {
    expect(cashSummary(txs, { depots: [depot('d1')], cash: entries, depot: null }).on).toBe(false)
    expect(f(cashSummary(txs, { depots: [depot('d1', '2026-02-01')], cash: [], depot: null }).balance)).toBe('484.00')
  })
  it('darf negativ werden', () => { expect(f(cashSummary(txs.slice(0, 1), { depots: on, cash: [], depot: null }).balance)).toBe('-1005.00') })
  it('ausgeschaltet: Verlauf und Zinsfuß exakt wie bisher', () => {
    const h = { 'AAA.DE': hist([['2026-01-02', 100], ['2026-02-02', 120], ['2026-03-03', 130]]) }, b: Book = { depots: [depot('d1')], cash: entries, depot: null }
    expect(buildSeries([sec()], txs, h, {}, '2026-03-03', {}, b)).toEqual(buildSeries([sec()], txs, h, {}, '2026-03-03')); expect(irr(txs, 780, '2027-03-03', b)).toBe(irr(txs, 780, '2027-03-03'))
  })
  // Beispiel aus docs/BERECHNUNG.md: 2.000 € eingezahlt, 1.000 € investiert, Kurs +20 %.
  // Ohne Konto zählt nur das investierte Geld: +20 %. Mit Konto gehört das Guthaben dazu: 2.200/2.000 = +10 %.
  it('nur Ein- und Auszahlungen sind Geldzufluss', () => {
    const t = [buy('2026-01-02', 10, 100)], h = { 'AAA.DE': hist([['2026-01-02', 100], ['2026-02-02', 120]]) }, r = (d: DepotInfo[], c: CashEntry[]) => period(buildSeries([sec()], t, h, {}, '2026-02-02', {}, { depots: d, cash: c, depot: null }).points, null)
    const mit = r(on, [cash('deposit', '2026-01-02', 2000)]), ohne = r([depot('d1')], [])
    expect(ohne.ttwror).toBeCloseTo(20, 10); expect(mit.ttwror).toBeCloseTo(10, 10); expect([ohne.gain, mit.gain]).toEqual([200, 200])
    // spätere Auszahlung ändert die Rendite nicht
    expect(r(on, [cash('deposit', '2026-01-02', 2000), cash('withdrawal', '2026-02-02', 700)]).ttwror).toBeCloseTo(10, 10)
  })
  it('Einschalten mitten im Leben des Depots verfälscht nichts', () => {
    const t = [buy('2026-01-02', 10, 100), sell('2026-03-02', 10, 144)], h = { 'AAA.DE': hist([['2026-01-02', 100], ['2026-02-01', 120], ['2026-02-02', 120], ['2026-03-02', 144], ['2026-04-02', 150]]) }
    const s = buildSeries([sec()], t, h, {}, '2026-04-02', {}, { depots: [depot('d1', '2026-02-02')], cash: [cash('deposit', '2026-02-02', 1200)], depot: null })
    // bis 02.02. +20 %, danach 2.400 -> 2.640 = +10 %, ab März nur Guthaben: zusammen +32 %
    expect(period(s.points, null).ttwror).toBeCloseTo(32, 8); expect(s.points.at(-1)!.value).toBeCloseTo(2640, 8); expect(s.negative).toBe(false)
  })
  it('Umbuchen zwischen zwei Depots am selben Tag ist für das Ganze kein Zufluss', () => {
    const d = [depot('d1', '2026-01-01'), depot('d2', '2026-01-01')], c = [cash('deposit', '2026-01-02', 1000), cash('withdrawal', '2026-02-02', 400), cash('deposit', '2026-02-02', 400, B)]
    const p = buildSeries([], [], {}, {}, '2026-03-02', {}, { depots: d, cash: c, depot: null }).points.at(-1)!; expect([p.value, p.index]).toEqual([1000, 1])
  })
  it('tief im Minus: keine erfundene Rendite, sondern ein Hinweis', () => {
    const s = buildSeries([sec()], [buy('2026-01-02', 10, 100, { fee: '10' })], { 'AAA.DE': hist([['2026-01-02', 100], ['2026-02-02', 90]]) }, {}, '2026-02-02', {}, { depots: on, cash: [], depot: null }); expect(s.negative).toBe(true); expect(s.points.at(-1)!.index).toBe(1)
  })
  it('Zinsfuß rechnet mit Einzahlungen und Guthaben', () => {
    const b: Book = { depots: [depot('d1', '2025-01-01')], cash: [cash('deposit', '2025-01-01', 1000)], depot: null }
    expect(irr([buy('2025-01-02', 5, 100)], 1100, '2026-01-01', b)).toBeCloseTo(10, 6)
    expect(irr([move('2025-01-02', 5, 'd1', 'd2')], 1, '2027-01-01', { ...b, depot: 'd2' })).toBeNull()
  })
  it('gebuchte Zinsen zählen vor Steuern zum Sparer-Pauschbetrag', () => { const o = taxYears({ trades: [], income: [], own: [], cash: entries, kindOf: () => 'share', until: 2026 }).get(2026)!; expect([f(o.interest), f(o.income)]).toEqual(['10.00', '10.00']) })
})
