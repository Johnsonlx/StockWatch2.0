import { describe, expect, it } from 'vitest'
import { buildLedger, deletePreview } from '../../src/core/ledger'
import { backupDue, makeBackup, planRestore } from '../../src/core/transfer'
import type { Extras, Security } from '../../src/core/types'
import { buy, data, sell, split } from './helpers'

const usd = (fx: string, fee = '0') => ({ currency: 'USD', fx_rate: fx, fee })
const META = [
  buy('2024-01-01', 11, '353.96', usd('1.1050', '1')), sell('2025-02-18', 6, '716.37', usd('1.0447')), buy('2025-07-16', 11, '702.91', usd('1.1602', '1')),
  sell('2026-08-04', 4, '587.94', usd('1.1515', '1')), sell('2026-12-15', 6, '657.72', usd('1.0733', '1')), sell('2026-12-27', 1, '736.89', usd('1.0695')),
]

describe('Vorschau vor dem Löschen', () => {
  // Von Hand: ohne den Verkauf vom 04.08.2026 nimmt der Verkauf vom 15.12.2026 noch 5 Stück aus dem Kauf 2024 statt nur 1.
  it('nennt geänderte spätere Verkäufe und das entfallende Ergebnis', () => {
    const p = deletePreview(META, META[3]!.id)
    expect(p.problem).toBeNull(); expect(p.removed!.toFixed(2)).toBe('759.68'); expect(p.quantity!.toFixed()).toBe('9')
    expect(p.changes.map(c => [c.date, c.before.toFixed(2), c.after.toFixed(2)])).toEqual([['2026-12-15', '325.68', '1467.78']])
  })
  it('stimmt für jede Buchung mit einer vollständigen Neuberechnung überein', () => {
    for (const t of META) {
      const rest = META.filter(x => x.id !== t.id), p = deletePreview(META, t.id)
      let after = null; try { after = buildLedger(rest) } catch { /* mehr verkauft als vorhanden */ }
      expect(!!p.problem).toBe(!after)
      if (after) for (const x of after.trades) expect(p.changes.find(c => c.txId === x.txId)?.after.toFixed(2) ?? buildLedger(META).trades.find(y => y.txId === x.txId)!.profit.toFixed(2)).toBe(x.profit.toFixed(2))
    }
  })
  it('sagt vorher, wenn ein Kauf oder Split nicht gelöscht werden kann', () => {
    const p = deletePreview(META, META[0]!.id); expect(p.problem!.tx.trade_date).toBe('2025-02-18')
    const s = [buy('2026-01-02', 10, '100'), split('2026-01-05', '4'), sell('2026-01-06', 40, '30')]
    expect(deletePreview(s, s[1]!.id).problem!.available.toFixed()).toBe('10')
  })
})

describe('Vorschau vor dem Wiederherstellen', () => {
  const sec = (id: string, symbol: string): Security => ({ id, symbol, name: symbol, currency: 'EUR', exchange: '', watched: false, sell_target: null, buy_target: null, note: '', sector: null, country: null, asset_class: null, target_weight: null, tax_class: null, created_at: '', updated_at: '' })
  const a = sec('s1', 'A'), b = sec('s2', 'B')
  const t1 = { ...buy('2026-01-02', 10, '100'), security_id: 's1' }, t2 = { ...buy('2026-01-03', 5, '20'), security_id: 's2' }, t3 = { ...buy('2026-01-04', 1, '7'), security_id: 's1', import_ref: 'csv:1' }
  const x: Extras = { prefs: {}, alertEmail: null, taxYears: [{ year: 2026, allowance: '1000', external: '0', bank_used: null, note: '' }], alerts: [], lastRun: null, lastResult: null }
  it('unterscheidet neu, vorhanden und inzwischen geändert', () => {
    const p = planRestore(makeBackup(data([a, b], [t1, t2, t3]), '', x), data([a], [{ ...t1, price: '100.00' }, { ...t3, quantity: '2' }]), { ...x, taxYears: [] })
    expect([p.securities.map(s => s.symbol), p.transactions.map(t => t.symbol), p.known, p.different.map(t => t.import_ref), p.taxYears]).toEqual([['B'], ['B'], 2, ['csv:1'], 1])
  })
  it('gleicher Stand: nichts kommt hinzu', () => {
    const p = planRestore(makeBackup(data([a, b], [t1, t2, t3]), '', x), data([a, b], [t1, t2, t3]), x)
    expect([p.securities.length, p.transactions.length, p.different.length, p.taxYears, p.alerts]).toEqual([0, 0, 0, 0, 0])
  })
})

describe('Erinnerung an die heruntergeladene Sicherung', () => {
  const t = { ...buy('2020-01-02', 1, '1'), created_at: '2026-01-01T10:00:00Z' }
  it.each([
    ['30 Tage nach der ersten Buchung', {}, '2026-01-31', true], ['vorher nicht', {}, '2026-01-30', false],
    ['nach Download wieder einen Monat Ruhe', { backupFile: '2026-03-01' }, '2026-03-30', false], ['danach erneut', { backupFile: '2026-03-01' }, '2026-03-31', true],
    ['„Später“ verschiebt', { backupFile: '2026-03-01', backupLater: '2026-04-05' }, '2026-05-04', false],
  ])('%s', (_n, prefs, today, due) => { expect(backupDue(prefs, [t], today)).toBe(due) })
  it('leeres Depot braucht keine', () => { expect(backupDue({}, [], '2026-12-01')).toBe(false) })
})
