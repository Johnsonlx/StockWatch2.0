import { describe, expect, it } from 'vitest'
import { inbox, unread, type InboxInput } from '../../src/core/inbox'

const base: InboxInput = { now: '2027-01-20T12:00:00Z', events: [], alerts: [], securities: [{ id: 's', symbol: 'SAP.DE', name: 'SAP', currency: 'EUR' }], transactions: [], plans: [], runs: [], backups: [] }
const ev = (id: number, event: string, at: string, detail = '', alert_id = 'a') => ({ id, alert_id, symbol: 'SAP.DE', name: 'SAP', event: event as 'triggered', detail, at })
const div = (id: string, created_at: string, amount = '12.5') => ({ id, security_id: 's', kind: 'dividend' as const, amount, currency: 'EUR', created_at })

describe('Nachrichten', () => {
  it('ausgelöster Alarm nennt Richtung und Kurs; gesendete Mails sind keine eigene Nachricht, fehlgeschlagene schon', () => {
    const r = inbox({ ...base, alerts: [{ id: 'a', kind: 'below' }], events: [ev(3, 'mail_failed', '2027-01-19T10:02:00Z', 'Grund'), ev(2, 'mail_sent', '2027-01-19T10:01:00Z'), ev(1, 'triggered', '2027-01-19T10:00:00Z', '99.5')] })
    expect(r.map(x => x.text)).toEqual(['E-Mail zum Alarm für SAP nicht gesendet. Grund', expect.stringMatching(/^SAP ist auf 99,50\s€ gefallen\. Dein Kursalarm hat ausgelöst\.$/)]); expect(r.every(x => x.counts)).toBe(true); expect(r[1]!.to).toBe('charts/SAP.DE')
  })
  it('gelöschter Alarm: ohne Richtung statt geraten', () => expect(inbox({ ...base, events: [ev(1, 'triggered', '2027-01-19T10:00:00Z', '99.5', 'weg')] })[0]!.text).toMatch(/^SAP steht bei 99,50\s€\. Dein Kursalarm hat ausgelöst\.$/))
  it('fälliger Sparplan zählt, erledigter oder pausierter nicht', () => {
    const plan = { id: 'p', security_id: 's', rhythm: 'month' as const, start_date: '2027-01-15', end_date: null, active: true }
    expect(inbox({ ...base, plans: [plan] })).toMatchObject([{ kind: 'Sparplan', at: '2027-01-15', to: 'sparplaene', counts: true }]); expect(inbox({ ...base, plans: [plan], runs: [{ plan_id: 'p', due_date: '2027-01-15' }] })).toEqual([]); expect(inbox({ ...base, plans: [{ ...plan, active: false }] })).toEqual([])
  })
  it('eigene Dividendenbuchung und Sicherung stehen da, zählen aber nicht als ungelesen', () => {
    const r = inbox({ ...base, transactions: [div('1', '2027-01-18T10:00:00Z')], backups: [{ id: 1, created_at: '2027-01-17T03:15:00Z', transactions: 7 }] })
    expect(r.map(x => [x.kind, x.counts])).toEqual([['Dividende', false], ['Sicherung', false]]); expect(r[0]!.amount).toEqual({ value: '12.5', currency: 'EUR' }); expect(unread(r, null, base.now)).toBe(0)
  })
  it('ein Import wird eine Nachricht, nicht hundert', () => { const r = inbox({ ...base, transactions: Array.from({ length: 30 }, (_, i) => div(String(i), `2027-01-18T10:00:${String(i).padStart(2, '0')}Z`)) }); expect(r).toHaveLength(1); expect(r[0]!.text).toBe('30 Dividenden gebucht.') })
  it('nur die letzten 90 Tage, neueste zuerst', () => expect(inbox({ ...base, backups: [{ id: 1, created_at: '2026-09-01T03:00:00Z', transactions: 1 }, { id: 2, created_at: '2027-01-01T03:00:00Z', transactions: 1 }, { id: 3, created_at: '2027-01-08T03:00:00Z', transactions: 1 }] }).map(x => x.at.slice(0, 10))).toEqual(['2027-01-08', '2027-01-01']))
  it('ungelesen ist alles nach dem letzten Besuch; auf einem neuen Gerät nur die letzten sieben Tage', () => {
    const r = inbox({ ...base, events: [ev(1, 'triggered', '2027-01-05T10:00:00Z', '1'), ev(2, 'triggered', '2027-01-18T10:00:00Z', '1'), ev(3, 'triggered', '2027-01-19T10:00:00Z', '1')] })
    expect(unread(r, null, base.now)).toBe(2); expect(unread(r, '2027-01-18T12:00:00Z', base.now)).toBe(1); expect(unread(r, '2027-01-20T00:00:00Z', base.now)).toBe(0)
  })
})
