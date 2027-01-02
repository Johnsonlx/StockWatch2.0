import { describe, expect, it } from 'vitest'
import { NOTICES, noticeGaps } from '../../src/core/access'
import { FAQ, plain, searchFaq } from '../../src/core/faq'

const all = FAQ.flatMap(t => t.items), ids = (t: string) => searchFaq(t).flatMap(x => x.items).map(i => i.id)
describe('Hilfe', () => {
  it('hat eindeutige Kennungen und Fragen, jede mit Antwort', () => {
    expect(new Set(all.map(i => i.id)).size).toBe(all.length); expect(new Set(all.map(i => i.q)).size).toBe(all.length)
    for (const i of all) { expect(i.a.length, i.id).toBeGreaterThan(0); for (const p of i.a) expect(plain(p), i.id).not.toMatch(/[*[\]]/) }
  })
  it('verweist nur auf Seiten, die es gibt', () => {
    const pages = ['charts', 'import', 'buchungen', 'sparplaene', 'depots', 'auswertung/freibetrag', 'auswertung/bericht', 'einstellungen', 'watchlist/alarme', 'nachrichten', 'impressum', 'datenschutz']
    for (const i of all) for (const m of i.a.join(' ').matchAll(/\]\(([^)]+)\)/g)) expect(pages, i.id).toContain(m[1])
  })
  it('findet Antworten über Wörter in beliebiger Reihenfolge, Umlaute und Nebenwörter', () => {
    expect(searchFaq('').flatMap(t => t.items)).toHaveLength(all.length); expect(ids('Handy weg')).toContain('handy-weg'); expect(ids('weg HANDY')).toContain('handy-weg')
    expect(ids('waehrung')).toContain('waehrung'); expect(ids('währung')).toContain('waehrung'); expect(ids('2fa')).toEqual(['code']); expect(ids('gestohlen')).toEqual(['handy-weg']); expect(ids('xyzabc')).toEqual([])
  })
})
describe('Vorlagen für die Mitteilung an alle', () => {
  it('passen in das Feld, Lücken werden erkannt', () => {
    for (const [name, t] of NOTICES) expect(t.length, name).toBeLessThanOrEqual(400)
    expect(noticeGaps(NOTICES.find(n => n[0] === 'Wartung')![1])).toEqual(['[Datum]', '[Uhrzeit]', '[Uhrzeit]']); expect(noticeGaps(NOTICES[0]![1])).toEqual([])
  })
})
