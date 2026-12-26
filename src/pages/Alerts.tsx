import { useState } from 'react'
import { moment, money, parseNumber, toInput } from '../core/format'
import type { Alert, AlertKind, SecurityDraft } from '../core/types'
import { useDepot, useExtras, useSave, useStore } from '../data/hooks'
import { AppError, explain, NOT_EXTENDED } from '../data/store'
import { Confirm, Dialog, toast } from '../ui/basics'
import { SecuritySearch } from '../ui/SecuritySearch'
import { Field } from '../ui/TransactionForm'

export const ALERT_KINDS: Record<AlertKind, string> = { buy: 'Kauflimit erreicht', sell: 'Verkaufsziel erreicht', below: 'Kurs fällt auf oder unter', above: 'Kurs steigt auf oder über' }

export function Alerts() {
  const d = useDepot(), x = useExtras(), [form, setForm] = useState(false), [gone, setGone] = useState<Alert | null>(null)
  const change = useSave<{ a: Alert; patch: Parameters<ReturnType<typeof useStore>['updateAlert']>[1]; done: string }>((s, v) => s.updateAlert(v.a.id, v.patch), v => v.done)
  const del = useSave<string>((s, id) => s.deleteAlert(id), 'Alarm gelöscht')
  if (x.isPending) return <p className="center quiet">Alarme werden geladen …</p>
  if (x.error) return <div className="empty"><p>{explain(x.error)}</p><button onClick={() => x.refetch()}>Erneut laden</button></div>
  if (!x.data) return <p className="notice">{NOT_EXTENDED}</p>
  const pos = new Map(d.positions.map(p => [p.security.id, p])), list = x.data.alerts.filter(a => pos.has(a.security_id))
  const groups: [string, Alert[]][] = [['Ausgelöst', list.filter(a => a.enabled && a.triggered_at)], ['Aktiv', list.filter(a => a.enabled && !a.triggered_at)], ['Ausgeschaltet', list.filter(a => !a.enabled)]]
  const item = (a: Alert) => {
    const p = pos.get(a.security_id)!, s = p.security, limit = a.kind === 'buy' ? s.buy_target : a.kind === 'sell' ? s.sell_target : a.price
    return <li key={a.id}><div><a href={`#/aktie/${s.id}`}><b>{s.name}</b></a> <span className="quiet">{s.symbol}</span><p>{ALERT_KINDS[a.kind]}{limit ? `: ${money(limit, s.currency)}` : ''}</p>
      {!limit && <p className="hint error">An dieser Aktie ist kein {a.kind === 'buy' ? 'Kauflimit' : 'Verkaufsziel'} mehr hinterlegt. Der Alarm ruht.</p>}
      {a.triggered_at && <p className="hint">Ausgelöst am {moment(a.triggered_at)} bei {money(a.triggered_price, s.currency)}{a.quote_at && `, Kurs vom ${moment(a.quote_at)}`}. {a.mail_state === 'sent' ? 'E-Mail gesendet.' : a.mail_state === 'no_address' ? 'Keine E-Mail, weil keine Adresse hinterlegt war.' : a.mail_state === 'failed' ? <span className="error">E-Mail nicht gesendet: {a.mail_error}</span> : 'E-Mail wird gesendet.'}</p>}
      {a.waiting && !a.triggered_at && <p className="hint">Wird scharf, sobald der Kurs die Grenze wieder verlassen hat.</p>}</div>
      <div className="r">{p.quote && <><b>{money(p.quote.price, p.quote.currency)}</b><p className="hint">{p.quote.stale ? 'veraltet, ' : ''}{moment(p.quote.asOf)}</p></>}</div>
      <div className="row-actions">{a.triggered_at && <button className="link" onClick={() => change.mutate({ a, done: 'Alarm wieder aktiv', patch: { enabled: true, triggered_at: null, waiting: true, mail_state: null, mail_error: null, mail_tries: 0 } })}>Erneut aktivieren</button>}
        <button className="link" onClick={() => change.mutate({ a, done: a.enabled ? 'Alarm ausgeschaltet' : 'Alarm eingeschaltet', patch: { enabled: !a.enabled } })}>{a.enabled ? 'Ausschalten' : 'Einschalten'}</button><button className="link" onClick={() => setGone(a)}>Löschen</button></div></li>
  }
  return (
    <>
      <div className="bar-head"><h1>Kursalarme</h1><button className="primary" onClick={() => setForm(true)}>Alarm anlegen</button></div>
      <Monitor lastRun={x.data.lastRun} result={x.data.lastResult} />
      {list.length === 0 ? <p className="placeholder">Noch kein Alarm. Du bekommst eine E-Mail, sobald ein Kurs deine Grenze erreicht, auch wenn StockWatch nicht geöffnet ist.</p>
        : groups.filter(g => g[1].length).map(([title, rows]) => <section key={title}><h2>{title}</h2><ul className="entries">{rows.map(item)}</ul></section>)}
      <Address key={x.data.alertEmail ?? ''} email={x.data.alertEmail} />
      <p className="hint">Geprüft wird werktags alle 15 Minuten, dazu kommen je nach Börse etwa 15 Minuten Kursverzögerung. Kurze Ausschläge dazwischen können unbemerkt bleiben. Eine Meldung ist keine Garantie, dass du zu diesem Kurs kaufen oder verkaufen kannst.</p>
      {form && <AlertForm onClose={() => setForm(false)} />}
      {gone && <Confirm title="Alarm löschen?" text={`${pos.get(gone.security_id)?.security.name}: ${ALERT_KINDS[gone.kind]}. Kauflimit und Verkaufsziel der Aktie bleiben erhalten.`} action="Alarm löschen" busy={del.isPending} onClose={() => setGone(null)} onYes={() => del.mutate(gone.id, { onSettled: () => setGone(null) })} />}
    </>)
}
function Monitor({ lastRun, result }: { lastRun: string | null; result: string | null }) {
  if (!lastRun) return <p className="notice">Die automatische Prüfung ist noch nicht eingerichtet. Alarme lösen erst aus, wenn der Zeitplan in Supabase läuft (Datei „alarme-einschalten.sql“).</p>
  // Über Wochenende und Feiertage ruht der Zeitplan höchstens gut drei Tage
  if (Date.now() - Date.parse(lastRun) > 80 * 3_600_000) return <p className="notice">Die letzte automatische Prüfung war am {moment(lastRun)}. Der Zeitplan scheint nicht mehr zu laufen. Bitte in Supabase prüfen.</p>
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
/** Alarme für Kauflimit und Verkaufsziel nutzen die Werte an der Aktie, statt sie doppelt zu speichern. */
export function AlertForm({ onClose, security: fixed }: { onClose: () => void; security?: string }) {
  const d = useDepot(), [id, setId] = useState(fixed ?? ''), [search, setSearch] = useState(false), [draft, setDraft] = useState<SecurityDraft | null>(null), [kind, setKind] = useState<AlertKind>('below'), [text, setText] = useState(''), [tried, setTried] = useState(false)
  const s = d.securities.find(x => x.id === id || (draft && x.symbol === draft.symbol)), chosen = s ?? draft, quote = d.positions.find(p => p.security.id === s?.id)?.quote
  const current = kind === 'buy' ? s?.buy_target : kind === 'sell' ? s?.sell_target : null
  const pick = (k: AlertKind) => { setKind(k); if (k === 'buy') setText(toInput(s?.buy_target)); else if (k === 'sell') setText(toInput(s?.sell_target)) }
  const n = parseNumber(text), value = 'value' in n && Number(n.value) > 0 ? n.value : null
  const now = quote && value && !quote.stale ? (kind === 'buy' || kind === 'below' ? quote.price <= Number(value) : quote.price >= Number(value)) : false
  const save = useSave<void>(async store => {
    let sid = s?.id
    if (!sid) {
      await store.addSecurity({ ...draft!, watched: true })
      sid = (await store.load()).securities.find(x => x.symbol === draft!.symbol)?.id
      if (!sid) throw new AppError('Die Aktie konnte nicht angelegt werden.')
    }
    if (kind === 'buy' && value !== current) await store.updateSecurity(sid, { buy_target: value })
    if (kind === 'sell' && value !== current) await store.updateSecurity(sid, { sell_target: value })
    await store.addAlert({ security_id: sid, kind, price: kind === 'below' || kind === 'above' ? value : null })
  }, 'Alarm angelegt')
  const sorted = [...d.securities].sort((a, b) => a.name.localeCompare(b.name, 'de'))
  return <Dialog title="Kursalarm anlegen" onClose={onClose}><form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (chosen?.currency && value && !save.isPending) save.mutate(undefined, { onSuccess: onClose }) }}><div className="dialog-body tall">
    {search && !draft ? <SecuritySearch autoFocus onPick={x => { if (!x.currency) return toast('Für dieses Symbol liefert die Kursquelle keinen Kurs. Ein Alarm würde nie auslösen.', 'error'); setDraft(x); setSearch(false) }} />
      : fixed || draft ? <div className="picked"><div><b>{chosen?.name}</b><small>{chosen?.symbol}</small></div>{!fixed && <button type="button" className="link" onClick={() => { setDraft(null); setId('') }}>Andere wählen</button>}</div>
        : <Field label="Aktie" error={tried && !chosen ? 'Bitte eine Aktie wählen.' : undefined} hint={<button type="button" className="link" onClick={() => setSearch(true)}>Andere Aktie suchen</button>}>{p => <select {...p} value={id} onChange={e => { setId(e.target.value); setKind('below'); setText('') }}><option value="">Bitte wählen</option>{sorted.map(x => <option key={x.id} value={x.id}>{x.name} ({x.symbol})</option>)}</select>}</Field>}
    <Field label="Auslöser">{p => <select {...p} value={kind} onChange={e => pick(e.target.value as AlertKind)}>{(Object.keys(ALERT_KINDS) as AlertKind[]).map(k => <option key={k} value={k}>{ALERT_KINDS[k]}</option>)}</select>}</Field>
    <Field label={`Kursgrenze${chosen ? ` in ${chosen.currency}` : ''}`} error={tried && !value ? ('error' in n ? n.error : 'Der Wert muss größer als 0 sein.') : undefined} hint={<>{quote && `Aktueller Kurs: ${money(quote.price, quote.currency)}. `}{(kind === 'buy' || kind === 'sell') && `Wird als ${kind === 'buy' ? 'Kauflimit' : 'Verkaufsziel'} an der Aktie gespeichert.`}</>}>{p => <input {...p} inputMode="decimal" value={text} onChange={e => setText(e.target.value)} />}</Field>
    {now && <p className="notice">Der aktuelle Kurs hat diese Grenze schon erreicht. Der Alarm löst bei der nächsten Prüfung aus.</p>}</div>
    <footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>Alarm speichern</button></footer></form></Dialog>
}
