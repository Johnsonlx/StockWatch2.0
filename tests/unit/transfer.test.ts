import { describe, expect, it } from 'vitest'
import { analyseLegacy, checkLegacy, finishLegacy, readLegacy, readLegacyCloud } from '../../src/core/legacy'
import { makeBackup, readBackup } from '../../src/core/transfer'
import { buy, sec, sell } from './helpers'

const stock = { id: '1', symbol: 'AAPL', name: 'Apple', currency: 'USD', targetPrice: 300, purchases: [{ id: 'b1', buyPrice: 100, shares: 10, buyDate: '2025-01-02', buyTime: '10:00' }, { id: 'b2', buyPrice: 200, shares: 10, buyDate: '2025-02-03', buyTime: '' }], sales: [{ id: 'v1', shares: 5, sellPrice: 250, sellDate: '2025-03-03', avgBuyPrice: 150, realizedPL: 750, adjustments: [] }] }
const all = (dump: unknown) => analyseLegacy(readLegacy(dump))

describe('Altdaten', () => {
  it('übernimmt Käufe und Verkäufe und rechnet neu nach', () => {
    const [s] = all({ version: 3, portfolio: [stock] })
    const c = checkLegacy(s!, '2025-01-01')
    expect([Number(c.quantity), Number(c.realized), c.quantityMatches, c.realizedMatches]).toEqual([15, 750, true, true])
    expect(s!.sellTarget).toBe('300')
  })
  it('zeigt abweichende Gewinne aus der Durchschnittsmethode', () => {
    const [s] = all([{ ...stock, sales: [{ ...stock.sales[0], realizedPL: 500 }] }])
    expect(checkLegacy(s!, '2025-01-01')).toMatchObject({ quantityMatches: true, realizedMatches: false })
  })
  it('rekonstruiert gelöschte Käufe verkaufter Positionen, doppelt protokollierte Verkäufe nur einmal', () => {
    const dump = { sw_p: JSON.stringify([stock]), sw_trades: JSON.stringify([{ id: 'v1', type: 'sell', symbol: 'AAPL', shares: 5, price: 250, avgBuyPrice: 150, date: '2025-03-03', realizedPL: 750 }, { id: 'v9', type: 'sell', symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', shares: 3, price: 200, avgBuyPrice: 150, date: '2025-04-04', realizedPL: 150 }]), sw_wl: JSON.stringify([{ sym: 'BMW.DE', name: 'BMW' }]) }
    const r = all(dump)
    expect(r.map(s => [s.symbol, s.raw.length, s.reconstructed, s.watched])).toEqual([['AAPL', 3, 0, false], ['BMW.DE', 0, 0, true], ['SAP.DE', 2, 1, false]])
    expect(checkLegacy(r[2]!, '2025-01-01')).toMatchObject({ realizedMatches: true, quantityMatches: true })
    expect(r[2]!.raw[0]!.note).toContain('Rekonstruiert')
  })
  it('Pence-Preise werden umgerechnet', () => {
    const [s] = all([{ symbol: 'SHEL.L', currency: 'GBp', targetPrice: 3000, purchases: [{ id: 'x', buyPrice: 2500, shares: 1, buyDate: '2025-01-02' }] }])
    expect([s!.currency, s!.raw[0]!.price, s!.sellTarget]).toEqual(['GBP', '25', '30'])
  })
  it('ältestes Format ohne Kaufliste', () => {
    const [s] = all([{ id: '7', symbol: 'sap.de', buyPrice: 100, shares: 2, buyDate: '2024-01-02', target_price: 150 }])
    expect([s!.symbol, s!.currency, s!.raw.length, s!.sellTarget]).toEqual(['SAP.DE', 'EUR', 1, '150'])
  })
  it('Cloud-Zeilen mit {buys, sales}', () => {
    const [s] = analyseLegacy(readLegacyCloud([{ symbol: 'AAPL', currency: 'USD', target_price: 300, purchases: { buys: stock.purchases, sales: stock.sales } }], null))
    expect(s!.raw).toHaveLength(3)
  })
  it('meldet Überverkauf und fehlende Werte statt zu raten', () => {
    const [s] = all([{ ...stock, sales: [{ ...stock.sales[0], shares: 99 }], purchases: [...stock.purchases, { id: 'kaputt', shares: 1 }] }])
    expect(checkLegacy(s!, '2025-01-01').error).toContain('vorhanden waren nur 20')
    expect(s!.problems).toHaveLength(1)
  })
  it('nutzt den Währungskurs des Buchungstages und bricht ohne Kurs ab', () => {
    const r = all([stock]), choice = { AAPL: { include: true, currency: 'USD' } }
    const p = finishLegacy(r, choice, { USD: [['2025-01-01', 1.04], ['2025-02-01', 1.03], ['2025-03-01', 1.05]] }, '2025-01-01')
    expect(p.transactions.map(t => t.fx_rate)).toEqual(['1.04', '1.03', '1.05'])
    expect(() => finishLegacy(r, choice, {}, '2025-01-01')).toThrow('kein Umrechnungskurs')
  })
  it('Kennungen sind stabil, Wiederholung erzeugt dieselben Verweise', () => {
    const refs = () => all([stock])[0]!.raw.map(t => t.import_ref)
    expect(refs()).toEqual(refs())
    expect(new Set(refs()).size).toBe(3)
  })
  it('unbekannte Dateien werden abgelehnt', () => expect(() => readLegacy({ foo: 1 })).toThrow('Unbekanntes Format'))
})
describe('Sicherung', () => {
  const b = () => makeBackup([sec()], [sell('2026-02-01', 1, 5), buy('2026-01-01', 1, 4, { import_ref: 'legacy:x' })], '2026-01-01')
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
