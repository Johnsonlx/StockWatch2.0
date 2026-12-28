import { describe, expect, it } from 'vitest'
import { buildLedger, dec } from '../../src/core/ledger'
import { emptyYear, rules, taxKind, taxYears, type TaxKind } from '../../src/core/tax'
import type { CashEntry, TaxYear } from '../../src/core/types'
import { buy, div, sec, sell } from './helpers'

const kinds: Record<string, TaxKind> = { a: 'share', e: 'equity', m: 'mixed', f: 'fund', c: 'none' }
const run = (txs: ReturnType<typeof buy>[], own: Partial<TaxYear>[] = [], cash: CashEntry[] = []) => {
  const l = [...new Set(txs.map(t => t.security_id))].map(id => buildLedger(txs.filter(t => t.security_id === id)))
  return taxYears({ trades: l.flatMap(x => x.trades), income: l.flatMap(x => x.income), cash, own: own.map(o => ({ ...emptyYear(o.year!), ...o })), kindOf: id => kinds[id]!, until: 2026 })
}
const on = (id: string) => ({ security_id: id })
const n = (...x: ({ toNumber(): number } | null)[]) => x.map(v => v && v.toNumber())

describe('Sätze je Jahr', () => {
  it('Pauschbetrag und Teilfreistellung mit Beginn der Geltung', () => {
    expect([2022, 2023, 2026].map(y => rules(y).allowance)).toEqual([801, 1000, 1000])
    expect([2017, 2018, 2026].map(y => rules(y).exempt.equity)).toEqual([0, 30, 30])
    expect(rules(2026).exempt).toEqual({ equity: 30, mixed: 15, realestate: 60, realestate_foreign: 80 })
    expect([2027, 2028].map(y => rules(y).open)).toEqual([false, true]) // Fortgeltung längstens bis Ende 2027
  })
  it('Vorgabe aus der Anlageklasse; bei Fonds wird keine Teilfreistellung geraten', () => {
    const k = (asset: string | null, own: string | null = null) => taxKind(sec({ asset_class: asset, tax_class: own }), undefined)
    expect([k(null), k('stock'), k('etf'), k('fund'), k('bond'), k('crypto'), k('etf', 'equity')]).toEqual(['share', 'share', 'fund', 'fund', 'other', 'none', 'equity'])
  })
})

describe('Verlustverrechnung mit getrenntem Topf', () => {
  it('Aktienverlust mindert nur Aktiengewinne und wandert ins nächste Jahr', () => {
    // 2024: Verlust 500, Dividende 300 -> Erträge 300, Topf Aktien 500
    // 2025: Gewinn 200 -> Erträge 0, Topf 300.  2026: Gewinn 1.000 -> Erträge 700, Topf 0
    const t = [buy('2023-01-02', 30, 100, on('a')), sell('2024-02-01', 10, 50, on('a')), div('2024-05-02', 300, on('a')), sell('2025-02-03', 10, 120, on('a')), sell('2026-02-02', 10, 200, on('a'))], y = run(t)
    expect(n(y.get(2024)!.income, y.get(2024)!.potShares)).toEqual([300, 500])
    expect(n(y.get(2025)!.inShares, y.get(2025)!.income, y.get(2025)!.potShares, y.get(2025)!.left)).toEqual([500, 0, 300, 1000])
    expect(n(y.get(2026)!.inShares, y.get(2026)!.shares, y.get(2026)!.income, y.get(2026)!.potShares, y.get(2026)!.left)).toEqual([300, 700, 700, 0, 300])
  })
  it('übriger Verlust mindert auch Dividenden und Aktiengewinne', () => {
    // Fonds ohne Teilfreistellung -800, Dividende 300, Aktiengewinn 400: 300 - 800 = -500, dann 400 - 500 = -100
    const t = [buy('2025-01-02', 10, 100, on('f')), sell('2026-02-02', 10, 20, on('f')), buy('2025-01-02', 10, 100, on('a')), sell('2026-02-02', 10, 140, on('a')), div('2026-05-05', 300, on('a'))]
    expect(n(run(t).get(2026)!.income, run(t).get(2026)!.potOther, run(t).get(2026)!.potShares)).toEqual([0, 100, 0])
  })
  it('Pauschbetrag kommt erst nach der Verlustverrechnung', () => {
    // Aktiengewinn 1.200, Vortrag 500 laut Bank Ende 2025: 700 statt 1.200, es bleiben 300 frei
    const t = [buy('2026-01-02', 10, 100, on('a')), sell('2026-02-02', 10, 220, on('a'))]
    expect(n(run(t, [{ year: 2025, bank_loss_shares: '500' }]).get(2026)!.left)).toEqual([300])
  })
})

describe('Teilfreistellung', () => {
  // Aktien-ETF: Gewinn 1.000 -> 700, Ausschüttung 100 -> 70. Mischfonds: Verlust 200 -> 170 (§ 21 InvStG kürzt auch Verluste).
  const t = [buy('2025-01-02', 10, 100, on('e')), sell('2026-02-02', 10, 200, on('e')), div('2026-05-05', 100, on('e')), buy('2025-01-02', 10, 100, on('m')), sell('2026-02-02', 10, 80, on('m'))]
  it('kürzt Gewinne, Ausschüttungen und Verluste', () => {
    const y = run(t).get(2026)!
    expect(n(y.other, y.dividends, y.income, y.exempt)).toEqual([530, 70, 600, 300]) // steuerfrei: 300 + 30 - 30
  })
  it('gilt erst ab 2018', () => expect(n(run([buy('2016-01-04', 1, 100, on('e')), div('2017-05-05', 100, on('e'))]).get(2017)!.dividends)).toEqual([100]))
})

it('eigene Werte der Bank haben Vorrang, auch für den Übertrag ins Folgejahr', () => {
  const t = [buy('2024-01-02', 20, 100, on('a')), sell('2025-02-03', 10, 40, on('a')), sell('2026-02-02', 10, 190, on('a'))]
  const calc = run(t), own = run(t, [{ year: 2025, bank_loss_shares: '250' }, { year: 2026, bank_used: '400' }])
  expect(n(calc.get(2025)!.potShares, calc.get(2026)!.income, calc.get(2026)!.left)).toEqual([600, 300, 700])
  expect(n(own.get(2025)!.potShares, own.get(2025)!.calcShares, own.get(2026)!.income)).toEqual([250, 600, 650])
  expect(n(own.get(2026)!.left, own.get(2026)!.calcLeft, own.get(2026)!.used)).toEqual([600, 350, 400]); expect(own.get(2026)!.pct).toBe(40)
})
it('Zinsen und weitere Erträge zählen zum allgemeinen Topf, Kryptowährungen gar nicht', () => {
  const cash = [{ id: '1', depot_id: 'd1', kind: 'interest', entry_date: '2026-03-01', amount: '50', tax: '10', note: '', import_ref: null, created_at: '' }] as CashEntry[]
  const y = run([buy('2025-01-02', 1, 100, on('c')), sell('2026-02-02', 1, 900, on('c')), buy('2025-01-02', 1, 100, on('f')), sell('2026-02-02', 1, 80, on('f'))], [{ year: 2026, external: '30' }], cash).get(2026)!
  expect(n(y.income, y.skipped)).toEqual([60, 800])
})
it('ohne Buchungen: laufendes Jahr mit vollem Freibetrag', () => expect(n(run([]).get(2026)!.left, dec(run([]).size))).toEqual([1000, 1]))
