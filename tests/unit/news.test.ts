import { describe, expect, it } from 'vitest'
import { mergeNews, newsSymbols } from '../../src/core/news'
import { coreName, parseFinnhubNews, parseNews } from '../../supabase/functions/market/providers'

const NOW = Date.parse('2027-01-20T12:00:00Z'), t = (h: number) => Math.floor(NOW / 1000) - h * 3600
const item = (title: string, x: object = {}) => ({ title, publisher: 'Quelle', link: 'https://news.example/' + encodeURIComponent(title), providerPublishTime: t(2), ...x })
const yahoo = (news: object[], name = 'SAP SE') => ({ quotes: [{ symbol: 'SAP.DE', longname: name }], news })

describe('News vom Anbieter', () => {
  it('übernimmt nur Überschrift, Quelle, Zeit und Adresse', () => expect(parseNews(yahoo([item('SAP hebt Prognose an', { thumbnail: 'x', uuid: '1' })]), 'SAP.DE', NOW)).toEqual([{ title: 'SAP hebt Prognose an', source: 'Quelle', at: '2027-01-20T10:00:00.000Z', url: 'https://news.example/SAP%20hebt%20Prognose%20an' }]))
  it('fremde Firmen fallen heraus: Es zählt das Symbol oder der Name als ganzes Wort', () => expect(parseNews(yahoo([item('Siemens meldet Zahlen'), item('SAPIENT wächst'), item('Tech-Werte gefragt', { relatedTickers: ['SAP.DE'] }), item('Cloud: SAP legt zu')]), 'SAP.DE', NOW).map(x => x.title)).toEqual(['Tech-Werte gefragt', 'Cloud: SAP legt zu']))
  it('ohne https, ohne Datum, aus der Zukunft oder älter als 30 Tage wird nichts gezeigt', () => expect(parseNews(yahoo([item('SAP a', { link: 'javascript:alert(1)' }), item('SAP b', { link: 'http://x.example' }), item('SAP c', { providerPublishTime: null }), item('SAP d', { providerPublishTime: t(-5) }), item('SAP e', { providerPublishTime: t(31 * 24) }), item('')]), 'SAP.DE', NOW)).toEqual([]))
  it('kennt Firmennamen ohne Rechtsform; allgemeine erste Wörter allein reichen nicht', () => { expect(coreName('Apple Inc.')).toBe('Apple'); expect(coreName('Deutsche Telekom AG')).toBe('Deutsche Telekom'); expect(coreName('Mercedes-Benz Group AG')).toBe('Mercedes-Benz'); expect(coreName('The Coca-Cola Company')).toBe('Coca-Cola'); expect(coreName('')).toBe('') })
  it('unbrauchbare Antwort ist ein Fehler, eine leere Liste nicht', () => { expect(() => parseNews({}, 'SAP.DE', NOW)).toThrow(); expect(parseNews({ quotes: [], news: [] }, 'SAP.DE', NOW)).toEqual([]) })
  it('Finnhub', () => expect(parseFinnhubNews([{ headline: 'Apple news', source: 'X', datetime: t(1), url: 'https://a.example/1' }, { headline: 'y', datetime: t(1), url: 'ftp://a' }], NOW)).toEqual([{ title: 'Apple news', source: 'X', at: '2027-01-20T11:00:00.000Z', url: 'https://a.example/1' }]))
})
describe('News in der App', () => {
  const n = (title: string, at: string, url = 'https://x.example/' + title) => ({ title, source: 'Q', at, url })
  it('dieselbe Meldung zu zwei Aktien steht einmal da und nennt beide; neueste zuerst', () => expect(mergeNews({ A: [n('alt', '2027-01-01T00:00:00Z'), n('beide', '2027-01-02T00:00:00Z')], B: [n('beide', '2027-01-02T00:00:00Z')] }).map(x => [x.title, x.symbols])).toEqual([['beide', ['A', 'B']], ['alt', ['A']]]))
  it('fragt Bestand vor Watchlist ab, ohne Verkauftes und höchstens 60', () => {
    const p = (symbol: string, value: number | null, held: boolean, watched = false) => ({ symbol, value, held, watched })
    expect(newsSymbols([p('W', null, false, true), p('K', 5, true), p('V', null, false), p('G', 50, true)])).toEqual(['G', 'K', 'W']); expect(newsSymbols(Array.from({ length: 80 }, (_, i) => p('S' + i, i, true)))).toHaveLength(60)
  })
})
