import { describe, expect, it } from 'vitest'
import { makeBackup, readBackup } from '../../src/core/transfer'
import { buy, data, sec, sell } from './helpers'

describe('Sicherung', () => {
  const b = () => makeBackup(data([sec()], [sell('2026-02-01', 1, 5), buy('2026-01-01', 1, 4, { import_ref: 'legacy:x' })]), '2026-01-01')
  it('Rundlauf ohne Verlust, in Buchungsreihenfolge', () => {
    const r = readBackup(JSON.parse(JSON.stringify(b())))
    expect(r.transactions.map(t => t.kind)).toEqual(['buy', 'sell'])
    expect(r.transactions[0]!.import_ref).toBe('legacy:x')
    expect(r.transactions[1]!.import_ref).toMatch(/^tx:/)
  })
  it.each([['Zahl', (x: any) => { x.transactions[0].price = 'abc' }], ['Datum', (x: any) => { x.transactions[0].trade_date = '1.1.26' }], ['Papier', (x: any) => { x.securities = [] }], ['Version', (x: any) => { x.version = 9 }], ['Format', (x: any) => { x.format = '' }]])('lehnt beschädigte Datei ab: %s', (_n, damage) => {
    const x = JSON.parse(JSON.stringify(b())); damage(x)
    expect(() => readBackup(x)).toThrow()
  })
})
