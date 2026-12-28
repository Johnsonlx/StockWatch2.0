import { describe, expect, it } from 'vitest'
import { dueDates, matchingBuy, nextDue, openDates, propose, ready, type Proposal } from '../../src/core/plans'
import type { SavingsPlan } from '../../src/core/types'
import { buy, hist, quote } from './helpers'

const plan = (o: Partial<SavingsPlan> = {}): SavingsPlan => ({ id: 'p1', security_id: 's1', depot_id: 'd1', amount: '100', fee: '0', rhythm: 'month', start_date: '2026-01-15', end_date: null, active: true, import_ref: null, created_at: '', ...o })
describe('Termine', () => {
  it.each([
    ['Monatsende bleibt Monatsende', { start_date: '2026-01-31' }, '2026-05-31', ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']],
    ['Schaltjahr', { start_date: '2028-01-30' }, '2028-03-30', ['2028-01-30', '2028-02-29', '2028-03-30']],
    ['über den Jahreswechsel', { start_date: '2026-11-15', rhythm: 'quarter' as const }, '2027-06-01', ['2026-11-15', '2027-02-15', '2027-05-15']],
    ['alle zwei Wochen, auch über die Zeitumstellung', { start_date: '2026-03-20', rhythm: 'two_weeks' as const }, '2026-04-20', ['2026-03-20', '2026-04-03', '2026-04-17']],
    ['mit Enddatum', { end_date: '2026-02-20' }, '2026-06-01', ['2026-01-15', '2026-02-15']], ['Start in der Zukunft', { start_date: '2027-01-01' }, '2026-06-01', []],
  ])('%s', (_n, o, until, want) => { expect(dueDates(plan(o), until)).toEqual(want) })
  it('verpasste Termine bleiben offen, gebuchte und ausgelassene nicht; pausiert schlägt nichts vor', () => {
    const runs = [{ plan_id: 'p1', due_date: '2026-02-15', status: 'booked' as const, transaction_id: 't' }, { plan_id: 'p1', due_date: '2026-03-15', status: 'skipped' as const, transaction_id: null }, { plan_id: 'anderer', due_date: '2026-01-15', status: 'booked' as const, transaction_id: null }]
    expect(openDates(plan(), runs, '2026-04-20')).toEqual(['2026-01-15', '2026-04-15']); expect(openDates(plan({ active: false }), runs, '2026-04-20')).toEqual([])
    expect(nextDue(plan(), '2026-04-15')).toBe('2026-05-15'); expect(nextDue(plan({ end_date: '2026-05-01' }), '2026-04-15')).toBeNull()
  })
})
describe('Vorschlag', () => {
  const h = hist([['2026-01-14', 40], ['2026-01-16', 48], ['2026-01-19', 50]])
  // Von Hand: (100 - 1,50) / 48 = 2,052083
  it('rechnet Bruchstücke, die Gebühr ist in der Rate enthalten', () => {
    const p = propose(plan({ fee: '1.5' }), '2026-01-16', h, null, {}, '2026-02-01') as Proposal; expect([p.day, p.price, p.quantity.toFixed()]).toEqual(['2026-01-16', 48, '2.052083'])
  })
  it('handelsfreier Tag: der nächste Handelstag gilt', () => { expect((propose(plan(), '2026-01-17', h, null, {}, '2026-02-01') as Proposal).day).toBe('2026-01-19') })
  it('Samstag ohne neuen Kurs: warten statt raten', () => {
    expect(propose(plan(), '2026-01-24', h, quote({ asOf: '2026-01-23T16:30:00Z' }), {}, '2026-01-24')).toEqual({ due: '2026-01-24', wait: 'day' })
    expect(ready(propose(plan(), '2026-01-24', undefined, undefined, {}, '2026-01-24'))).toBe(false)
  })
  it('heute mit frischem Kurs; ein veralteter zählt nicht', () => {
    expect((propose(plan(), '2026-01-26', h, quote({ price: 52, asOf: '2026-01-26T10:00:00Z' }), {}, '2026-01-26') as Proposal).price).toBe(52)
    expect(ready(propose(plan(), '2026-01-26', h, quote({ asOf: '2026-01-26T10:00:00Z', stale: true }), {}, '2026-01-26'))).toBe(false)
  })
  it('Fremdwährung mit EZB-Kurs des Handelstags; ohne Kurs kein Vorschlag', () => {
    const u = hist([['2026-01-15', 55]], { currency: 'USD' }); expect((propose(plan(), '2026-01-15', u, null, { USD: [['2026-01-15', 1.1]] }, '2026-02-01') as Proposal).quantity.toFixed()).toBe('2')
    expect(propose(plan(), '2026-01-15', u, null, {}, '2026-02-01')).toEqual({ due: '2026-01-15', wait: 'rate' })
  })
  it('große Lücke in den Kursen wird nicht überbrückt', () => { expect(propose(plan(), '2026-01-01', hist([['2026-02-01', 9]]), null, {}, '2026-03-01')).toEqual({ due: '2026-01-01', wait: 'price' }) })
  it('erkennt einen schon importierten Kauf', () => {
    const t = buy('2026-01-16', '2.05', '48.5'), far = buy('2026-02-16', '2.05', '48.5')
    expect(matchingBuy(plan(), '2026-01-15', [far, t], [])!.id).toBe(t.id); expect(matchingBuy(plan(), '2026-01-15', [t], [{ plan_id: 'x', due_date: '', status: 'booked', transaction_id: t.id }])).toBeNull(); expect(matchingBuy(plan({ depot_id: 'd2' }), '2026-01-15', [t], [])).toBeNull()
  })
})
