import { useState } from 'react'
import { moment, money } from '../core/format'
import { alertLimit, alertState, direction, STATES } from '../core/alerts'
import { viewOnly } from '../core/markets'
import type { Alert, SecurityDraft } from '../core/types'
import { useDepot, useExtras, useSave, useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'
import { Confirm, Dialog, toast } from '../ui/basics'
import { ALERT_KINDS, channelText, FiredText, StateButtons, useAlertActions } from '../ui/alerts'
import { Push } from '../ui/Push'
import { AlertLog } from '../ui/AlertLog'
import { go } from '../ui/route'
import { SecuritySearch } from '../ui/SecuritySearch'
import { chartPath } from './Charts'
import { Field } from '../ui/TransactionForm'

export function Alerts() {
  const d = useDepot(), x = useExtras(), [adding, setAdding] = useState(false), [only, setOnly] = useState<string | null>(null), [gone, setGone] = useState<Alert | null>(null), { change, del } = useAlertActions(x.data)
  if (x.isPending) return <p className="center quiet">Alarme werden geladen …</p>
  if (x.error) return <div className="empty"><p>{explain(x.error)}</p><button onClick={() => x.refetch()}>Erneut laden</button></div>
  if (!x.data) return <p className="notice">{NOT_EXTENDED}</p>
  const pos = new Map(d.positions.map(p => [p.security.id, p])), list = x.data.alerts.filter(a => pos.has(a.security_id))
  const extras = x.data, groups = (['triggered', 'active', 'paused', 'off'] as const).map(k => [STATES[k], list.filter(a => alertState(a) === k)] as const)
  const shown = groups.some(g => g[0] === only && g[1].length) ? only : null // ist die Gruppe leer geworden, gilt wieder „Alle“
  const item = (a: Alert) => {
    const p = pos.get(a.security_id)!, s = p.security, limit = alertLimit(a, s), down = direction(a.kind) === 'down'
    return <li key={a.id}><div><a href={`#/aktie/${s.id}`}><b>{s.name}</b></a> <span className="quiet">{s.symbol}</span><p><span className={down ? 'down' : 'up'} aria-hidden="true">{down ? '▼' : '▲'}</span> {ALERT_KINDS[a.kind]}{limit ? `: ${money(limit, s.currency)}` : ''}</p>
      <p className="hint">Nachricht: {channelText(a, extras)}, angelegt am {moment(a.created_at)}</p>
      {!limit && <p className="hint error">An dieser Aktie ist kein {a.kind === 'buy' ? 'Kauflimit' : 'Verkaufsziel'} mehr hinterlegt. Der Alarm ruht.</p>}
      <FiredText a={a} currency={s.currency} />
      {a.waiting && alertState(a) === 'active' && <p className="hint">Wird scharf, sobald der Kurs die Grenze wieder verlassen hat.</p>}</div>
      <div className="r">{p.quote && <><b>{money(p.quote.price, p.quote.currency)}</b><p className="hint">{p.quote.stale ? 'veraltet, ' : ''}{moment(p.quote.asOf)}</p></>}</div>
      <div className="row-actions"><StateButtons a={a} extras={extras} change={change} /><a href={`#/${chartPath(s.symbol)}/alarm/${a.id}`}>Im Chart bearbeiten</a><button className="link" onClick={() => setGone(a)}>Löschen</button></div></li>
  }
  return (
    <>
      <div className="bar-head"><h1>Kursalarme</h1><button className="primary" onClick={() => setAdding(true)}>Alarm anlegen</button></div>
      <Monitor lastRun={x.data.lastRun} result={x.data.lastResult} />
      {list.length === 0 ? <p className="placeholder">Noch kein Alarm. Du bekommst eine Nachricht, sobald ein Kurs deine Grenze erreicht, auch wenn StockWatch nicht geöffnet ist.</p>
        : <>{groups.filter(g => g[1].length).length > 1 && <div className="segments small five" role="group" aria-label="Status"><button aria-pressed={!shown} onClick={() => setOnly(null)}>Alle ({list.length})</button>{groups.filter(g => g[1].length).map(([t, r]) => <button key={t} aria-pressed={shown === t} onClick={() => setOnly(t)}>{t} ({r.length})</button>)}</div>}{groups.filter(g => g[1].length && (!shown || g[0] === shown)).map(([title, rows]) => <section key={title}><h2>{title}</h2><ul className="entries">{rows.map(item)}</ul></section>)}</>}
      <Address key={x.data.alertEmail ?? ''} email={x.data.alertEmail} />
      <Push channel={x.data.alertChannel ?? 'mail'} />
      <AlertLog />
      <p className="hint">Geprüft wird werktags alle 15 Minuten, dazu kommen je nach Börse etwa 15 Minuten Kursverzögerung. Kurze Ausschläge dazwischen können unbemerkt bleiben. Eine Meldung ist keine Garantie, dass du zu diesem Kurs kaufen oder verkaufen kannst, und löst keinen Auftrag aus.</p>
      {adding && <Choose onClose={() => setAdding(false)} />}
      {gone && <Confirm title="Alarm löschen?" text={`${pos.get(gone.security_id)?.security.name}: ${ALERT_KINDS[gone.kind]}. Kauflimit und Verkaufsziel der Aktie bleiben erhalten.`} action="Alarm löschen" busy={del.isPending} onClose={() => setGone(null)} onYes={() => del.mutate(gone, { onSettled: () => setGone(null) })} />}
    </>)
}
/** Erst die Aktie wählen, dann geht es im Chart weiter. */
function Choose({ onClose }: { onClose: () => void }) {
  const d = useDepot(), rows = [...d.securities].filter(s => !viewOnly(s.symbol)).sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const pick = (s: SecurityDraft) => {
    if (viewOnly(s.symbol)) return toast('Für Indizes und Währungen gibt es keine Kursalarme.', 'error')
    if (!s.currency) return toast('Für dieses Symbol liefert die Kursquelle keinen Kurs. Ein Alarm würde nie auslösen.', 'error')
    onClose(); go(`${chartPath(s.symbol)}/alarm`)
  }
  return <Dialog title="Kursalarm für welche Aktie?" onClose={onClose}><div className="dialog-body tall"><SecuritySearch autoFocus onPick={pick} />
    {rows.length > 0 && <div><p className="hint">Aus deinem Depot und deiner Watchlist</p><ul className="choose">{rows.map(s => <li key={s.id}><button type="button" onClick={() => pick(s)}><span>{s.name}</span><small>{s.symbol}</small></button></li>)}</ul></div>}</div></Dialog>
}
function Monitor({ lastRun, result }: { lastRun: string | null; result: string | null }) {
  if (!lastRun) return <p className="notice">Die automatische Prüfung ist noch nicht eingerichtet. Alarme lösen erst aus, wenn der Betreiber den Zeitplan eingeschaltet hat (Datei „alarme-einschalten.sql“).</p>
  // Über Wochenende und Feiertage ruht der Zeitplan höchstens gut drei Tage
  if (Date.now() - Date.parse(lastRun) > 80 * 3_600_000) return <p className="notice">Die letzte automatische Prüfung war am {moment(lastRun)}. Der Zeitplan scheint nicht mehr zu laufen. Bitte dem Betreiber Bescheid geben.</p>
  return <p className="hint">Zuletzt automatisch geprüft: {moment(lastRun)}{result && ` (${result})`}</p>
}
function Address({ email }: { email: string | null }) {
  const store = useStore(), [v, setV] = useState(email ?? ''), [busy, setBusy] = useState(false)
  const save = useSave<string>((s, e) => s.saveAlertEmail(e), e => (e.trim() ? 'E-Mail-Adresse gespeichert' : 'E-Mail-Adresse entfernt'))
  const ok = !v.trim() || /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(v.trim())
  const test = async () => { setBusy(true); try { const r = await store.testAlertMail(); toast(r.ok ? 'Testmail gesendet. Bitte auch im Spam-Ordner nachsehen.' : r.reason ?? 'Testmail nicht gesendet.', r.ok ? 'ok' : 'error') } catch (e) { toast(explain(e), 'error') } finally { setBusy(false) } }
  return <section aria-labelledby="mail"><h2 id="mail">Benachrichtigung</h2><form noValidate className="notes" onSubmit={e => { e.preventDefault(); if (!ok) return toast('Bitte eine gültige E-Mail-Adresse eingeben.', 'error'); save.mutate(v) }}>
    <Field label="E-Mail-Adresse für Kursalarme" error={ok ? undefined : 'Das ist keine gültige E-Mail-Adresse.'}>{p => <input {...p} type="email" autoComplete="email" value={v} onChange={e => setV(e.target.value)} />}</Field>
    <p className="actions"><button disabled={save.isPending || v.trim() === (email ?? '')}>Adresse speichern</button>{email && <button type="button" disabled={busy} onClick={test}>{busy ? 'Wird gesendet …' : 'Testmail senden'}</button>}</p></form></section>
}
