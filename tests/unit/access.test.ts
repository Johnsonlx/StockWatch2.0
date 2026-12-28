import { describe, expect, it } from 'vitest'
import { imprintGaps, imprintText, inviteLink, inviteState, parseImprint } from '../../src/core/access'

describe('Adminbereich', () => {
  it('Einladung: offen, aufgebraucht, abgelaufen; Link steht hinter dem #', () => {
    const now = Date.parse('2026-12-29T12:00:00Z'), i = { used: 0, max_uses: 2, expires_at: '2026-12-30T12:00:00Z' }
    expect(inviteState(i, now)).toBe('offen'); expect(inviteState({ ...i, used: 2 }, now)).toBe('aufgebraucht'); expect(inviteState({ ...i, used: 2, expires_at: '2026-12-29T12:00:00Z' }, now)).toBe('abgelaufen')
    expect(inviteLink('https://x.github.io/App/#/admin/einladungen', 'A1B2-C3D4-E5F6')).toBe('https://x.github.io/App/#/einladung/A1B2-C3D4-E5F6')
  })
  it('Impressum: hin und zurück gleich, Lücken und stehen gebliebene Beispieltexte werden erkannt', () => {
    const full = { name: 'Erika Beispiel', street: 'Musterweg 1', city: '12345 Musterstadt', mail: 'erika@example.org', phone: '0123 456' }
    expect(parseImprint(imprintText(full))).toEqual(full); expect(parseImprint(imprintText({ ...full, phone: '' }))).toEqual({ ...full, phone: '' }); expect(imprintGaps(full)).toEqual([])
    expect(imprintGaps(parseImprint('Erika Beispiel\nStraße und Hausnummer\nPLZ\nOrt\nE-Mail'))).toEqual(['Straße und Hausnummer', 'Postleitzahl und Ort', 'E-Mail-Adresse']); expect(imprintGaps(parseImprint(''))).toHaveLength(4)
  })
})
