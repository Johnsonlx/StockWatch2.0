import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { count, moment, num } from '../core/format'
import type { AlertEvent } from '../core/types'
import { useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'

const TEXT: Record<AlertEvent['event'], (d: string) => string> = { triggered: d => `Ausgelöst bei ${num(d, 2, 4)}`, mail_sent: () => 'E-Mail gesendet', mail_failed: d => `E-Mail nicht gesendet. ${d}`, no_address: () => 'Keine E-Mail, weil keine Adresse hinterlegt war', check_failed: d => `Prüfung nicht möglich: ${d}`, push_sent: d => `Push gesendet an ${count(Number(d) || 1, 'Gerät', 'Geräte')}`, push_failed: d => `Push nicht angekommen. ${d}` }
/** Wird erst beim Aufklappen geladen. */
export function AlertLog() {
  const store = useStore(), [open, setOpen] = useState(false), q = useQuery({ queryKey: ['alert-log'], queryFn: () => store.alertLog(), enabled: open, refetchInterval: 60_000 })
  return <details className="log" onToggle={e => setOpen(e.currentTarget.open)}><summary>Protokoll der Prüfungen und E-Mails</summary>
    {!open ? null : q.isPending ? <p className="quiet">Wird geladen …</p> : q.error ? <p className="error">{explain(q.error)}</p> : !q.data ? <p className="notice">{NOT_EXTENDED}</p> : <>
      <h3>Deine Alarme</h3>{q.data.events.length ? <ul className="entries">{q.data.events.map(e => <li key={e.id}><div><b>{e.name}</b> <span className="quiet">{e.symbol}</span><p className={e.event === 'mail_failed' || e.event === 'push_failed' || e.event === 'check_failed' ? 'error' : undefined}>{TEXT[e.event](e.detail)}</p></div><div className="r quiet">{moment(e.at)}</div></li>)}</ul> : <p className="hint">Noch keine Einträge.</p>}
      <h3>Letzte Prüfläufe</h3>{q.data.runs.length ? <ul className="entries">{q.data.runs.map(r => <li key={r.at}><div className={/fehlgeschlagen/i.test(r.result) ? 'error' : undefined}>{r.result}</div><div className="r quiet">{moment(r.at)}</div></li>)}</ul> : <p className="hint">Noch kein Lauf aufgezeichnet.</p>}
      <p className="hint">Eine fehlgeschlagene E-Mail wird bei den nächsten Prüfungen bis zu fünfmal erneut versucht. Prüfläufe bleiben 14 Tage, Alarmeinträge ein Jahr gespeichert.</p></>}</details>
}
