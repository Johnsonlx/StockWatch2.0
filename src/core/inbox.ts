/** Nachrichten: Ereignisse im eigenen Depot, aus vorhandenen Daten zusammengestellt. Es wird nichts zusätzlich gespeichert und nichts geschätzt. */
import { direction } from './alerts'
import { day, money, num } from './format'
import { openDates } from './plans'
import type { Alert, AlertEvent, BackupInfo, PlanRun, SavingsPlan, Security, Transaction } from './types'

export type MessageKind = 'Kursalarm' | 'Sparplan' | 'Dividende' | 'Sicherung'
export interface Message { id: string; kind: MessageKind; /** Datum oder Zeitpunkt */ at: string; text: string; /** Seite ohne #/ */ to: string; /** zählt als ungelesen; eigene Buchungen und Sicherungen nicht */ counts: boolean; problem?: true; amount?: { value: string; currency: string } }
export interface InboxInput {
  now: string
  events: readonly AlertEvent[]
  alerts: readonly Pick<Alert, 'id' | 'kind'>[]
  securities: readonly Pick<Security, 'id' | 'symbol' | 'name' | 'currency'>[]
  transactions: readonly Pick<Transaction, 'id' | 'security_id' | 'kind' | 'amount' | 'currency' | 'created_at'>[]
  plans: readonly Pick<SavingsPlan, 'id' | 'security_id' | 'rhythm' | 'start_date' | 'end_date' | 'active'>[]
  runs: readonly Pick<PlanRun, 'plan_id' | 'due_date'>[]
  backups: readonly Pick<BackupInfo, 'id' | 'created_at' | 'transactions'>[]
}
/** So lange bleibt eine Nachricht sichtbar. */
export const INBOX_DAYS = 90
/** Ab so vielen Dividenden an einem Tag ist es ein Import und wird eine einzige Nachricht. */
const BUNDLE = 4
const ago = (now: string, days: number) => new Date(Date.parse(now) - days * 86_400_000).toISOString()

/** Neueste zuerst. */
export function inbox(x: InboxInput): Message[] {
  const out: Message[] = [], by = new Map(x.securities.map(s => [s.id, s])), symbols = new Map(x.securities.map(s => [s.symbol, s])), kinds = new Map(x.alerts.map(a => [a.id, a.kind]))
  const told = new Set<string>()
  for (const e of x.events) {
    if (e.event === 'mail_sent' || e.event === 'push_sent') continue
    const base = { id: `a${e.id}`, kind: 'Kursalarm' as const, at: e.at, counts: true, to: `charts/${encodeURIComponent(e.symbol)}` }
    if (e.event === 'triggered') {
      const s = symbols.get(e.symbol), kind = kinds.get(e.alert_id), price = s ? money(e.detail, s.currency) : num(e.detail, 2, 4)
      out.push({ ...base, text: `${e.name} ${kind ? `ist auf ${price} ${direction(kind) === 'up' ? 'gestiegen' : 'gefallen'}` : `steht bei ${price}`}. Dein Kursalarm hat ausgelöst.` })
      continue
    }
    // Wiederholte Versuche am selben Tag sind eine Nachricht.
    const key = `${e.alert_id}|${e.event}|${e.at.slice(0, 10)}`
    if (told.has(key)) continue
    told.add(key)
    out.push({ ...base, problem: true, to: 'watchlist/alarme', text: e.event === 'mail_failed' ? `E-Mail zum Alarm für ${e.name} nicht gesendet. ${e.detail}`.trim() : e.event === 'push_failed' ? `Push zum Alarm für ${e.name} nicht angekommen. ${e.detail}`.trim() : e.event === 'no_address' ? `Keine E-Mail zum Alarm für ${e.name}, weil keine Adresse hinterlegt ist.` : `Der Alarm für ${e.name} konnte nicht geprüft werden. ${e.detail}`.trim() })
  }
  for (const p of x.plans) for (const due of openDates(p as SavingsPlan, x.runs as PlanRun[], x.now.slice(0, 10)))
    out.push({ id: `p${p.id}${due}`, kind: 'Sparplan', at: due, counts: true, to: 'sparplaene', text: `Sparplan für ${by.get(p.security_id)?.name ?? 'eine Aktie'} ist seit ${day(due)} fällig. Bitte prüfen und buchen.` })
  const days = new Map<string, InboxInput['transactions'][number][]>()
  for (const t of x.transactions) if (t.kind === 'dividend') { const d = t.created_at.slice(0, 10); days.set(d, [...(days.get(d) ?? []), t]) }
  for (const [d, list] of days) {
    const last = list.reduce((m, t) => (t.created_at > m ? t.created_at : m), '')
    if (list.length >= BUNDLE) { out.push({ id: `d${d}`, kind: 'Dividende', at: last, counts: false, to: 'auswertung/dividenden', text: `${list.length} Dividenden gebucht.` }); continue }
    for (const t of list) out.push({ id: `d${t.id}`, kind: 'Dividende', at: t.created_at, counts: false, to: `aktie/${t.security_id}`, text: `Dividende von ${by.get(t.security_id)?.name ?? 'einer Aktie'} gebucht.`, ...(t.amount != null && { amount: { value: String(t.amount), currency: t.currency } }) })
  }
  for (const b of x.backups) out.push({ id: `b${b.id}`, kind: 'Sicherung', at: b.created_at, counts: false, to: 'einstellungen', text: 'Automatische Sicherung erstellt.' })
  const first = ago(x.now, INBOX_DAYS)
  // Ein fälliger Sparplan bleibt stehen, bis er erledigt ist.
  return out.filter(m => m.at >= first || m.kind === 'Sparplan').sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id))
}
/** Ungelesen seit dem letzten Besuch. Ein Gerät ohne Besuch meldet nur die letzten sieben Tage. */
export const isNew = (m: Message, seen: string | null, now: string) => m.counts && Date.parse(m.at) > Date.parse(seen ?? ago(now, 7))
export const unread = (list: readonly Message[], seen: string | null, now: string) => list.filter(m => isNew(m, seen, now)).length
