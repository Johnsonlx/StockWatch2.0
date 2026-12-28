import { describe, expect, it } from 'vitest'
import { parseCountry, parseProfile } from '../../supabase/functions/market/providers'
import { classify, countryName, SECTORS } from '../../src/core/classify'
import { allocation } from '../../src/core/portfolio'
import { buildPositions } from '../../src/core/valuation'
import type { Profile } from '../../src/core/types'
import { buy, quote, sec } from './helpers'

const equity: Profile = { type: 'EQUITY', sector: 'Technology', country: 'US' }, etf: Profile = { type: 'ETF', sector: null, country: null }
describe('Einordnung', () => {
  it('Vorschlag gilt, solange nichts Eigenes eingetragen ist', () => expect(classify(sec(), equity)).toEqual({ sector: 'Technology', country: 'US', asset: 'stock' }))
  it('eigene Angaben haben immer Vorrang', () => expect(classify(sec({ sector: 'Energy', country: 'CN', asset_class: 'other' }), equity)).toEqual({ sector: 'Energy', country: 'CN', asset: 'other' }))
  it('ETF: Branche und Land gemischt, auch wenn die Quelle dazu etwas sagt', () => {
    expect(classify(sec(), etf)).toEqual({ sector: 'mixed', country: 'mixed', asset: 'etf' })
    expect(classify(sec(), { ...etf, sector: 'Technology', country: 'IE' })).toEqual({ sector: 'mixed', country: 'mixed', asset: 'etf' })
    expect(classify(sec({ asset_class: 'etf' }), undefined)).toEqual({ sector: 'mixed', country: 'mixed', asset: 'etf' })
  })
  it('ohne Quelle und ohne Angabe bleibt es offen, nichts wird geraten', () => {
    expect(classify(sec(), undefined)).toEqual({ sector: null, country: null, asset: null })
    expect(classify(sec(), { type: 'EQUITY', sector: 'Unbekanntes', country: null })).toEqual({ sector: null, country: null, asset: 'stock' })
  })
  it('deutsche Namen', () => { expect(SECTORS['Consumer Cyclical']).toBe('Zyklischer Konsum'); expect(countryName('US')).toBe('Vereinigte Staaten'); expect(countryName('mixed')).toBe('ETF, gemischt') })
})

it('Aufteilung nach Branche, Land und Anlageklasse', () => {
  // Von Hand: A 1.000, B 500, C 2.500, Summe 4.000. Technologie A+B = 37,5 %, gemischt 62,5 %.
  const s = [sec({ id: 'a', symbol: 'A', name: 'A' }), sec({ id: 'b', symbol: 'B', name: 'B' }), sec({ id: 'c', symbol: 'C', name: 'C' })]
  const t = [buy('2026-01-02', 10, 90, { security_id: 'a' }), buy('2026-01-02', 5, 90, { security_id: 'b' }), buy('2026-01-02', 25, 90, { security_id: 'c' })]
  const p = buildPositions(s, t, Object.fromEntries(['A', 'B', 'C'].map(x => [x, quote({ symbol: x })])), {}, '2026-01-10')
  const a = allocation(p, 'value', x => classify(x, x.id === 'c' ? etf : { ...equity, country: x.id === 'a' ? 'US' : null }))
  const show = (k: 'sectors' | 'countries' | 'assets') => a[k].map(x => [x.name, x.share, x.members!.map(m => m.symbol)])
  expect(show('sectors')).toEqual([['ETF, gemischt', 62.5, ['C']], ['Technologie', 37.5, ['A', 'B']]])
  expect(show('countries')).toEqual([['ETF, gemischt', 62.5, ['C']], ['Vereinigte Staaten', 25, ['A']], ['nicht zugeordnet', 12.5, ['B']]])
  expect(show('assets')).toEqual([['ETF', 62.5, ['C']], ['Aktie', 37.5, ['A', 'B']]])
})

describe('Antworten der Quellen', () => {
  // Aufbau wie von Yahoo am 28.12.2026 geliefert
  const y = { quotes: [{ symbol: 'ALV.F', quoteType: 'EQUITY', sector: 'Technology' }, { symbol: 'ALV.DE', quoteType: 'EQUITY', sector: 'Financial Services', sectorDisp: 'Financial Services', industry: 'Insurance - Diversified' }, { symbol: 'SXR8.DE', quoteType: 'ETF' }] }
  it('nimmt nur das genau gleiche Symbol', () => {
    expect(parseProfile(y, 'ALV.DE')).toEqual({ type: 'EQUITY', sector: 'Financial Services' })
    expect(parseProfile(y, 'SXR8.DE')).toEqual({ type: 'ETF', sector: null })
    expect(parseProfile(y, 'ALV')).toEqual({ type: null, sector: null })
  })
  it('Land nur als gültiger Code', () => { expect(parseCountry({ country: 'US', ticker: 'AAPL' })).toBe('US'); expect(parseCountry({})).toBeNull(); expect(parseCountry({ country: 'Germany' })).toBeNull() })
})
