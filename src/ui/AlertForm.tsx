import { useEffect, useRef, useState } from 'react'
import { alertLimit, CHANNELS, direction, sameAlert } from '../core/alerts'
import { money, parseNumber, pctSigned, toInput } from '../core/format'
import type { Alert, AlertChannel, AlertKind, Extras, Quote, Security, SecurityDraft } from '../core/types'
import { useSave } from '../data/hooks'
import { AppError } from '../data/store'
import { ALERT_KINDS } from './alerts'
import { Icon } from './basics'
import { usePush } from './Push'
import { Field } from './TransactionForm'

/** Eingaben eines neuen oder geänderten Alarms. Liegen beim Chart, damit Klick und Eingabefeld denselben Wert zeigen. */
export interface AlertDraft { edit?: Alert | undefined; kind: AlertKind; text: string; channel: AlertChannel | ''; on: boolean }
export const draftOf = (a: Alert, s: Security | undefined): AlertDraft => ({ edit: a, kind: a.kind, text: toInput(s ? alertLimit(a, s) : a.price), channel: a.channel ?? '', on: a.enabled && !a.paused })
export const draftValue = (x: AlertDraft | null) => { if (!x) return null; const n = parseNumber(x.text); return 'value' in n && Number(n.value) > 0 ? n.value : null }

interface Props { draft: AlertDraft; set: (d: AlertDraft) => void; onClose: (saved?: boolean) => void; security: Security | undefined; stock: SecurityDraft; quote: Quote | null | undefined; extras: Extras; /** vorhandene Alarme dieser Aktie */ own: Alert[] }
/** Manuelle Eingabe unter dem Chart. Kauf- und Verkaufsalarm nutzen die Werte an der Aktie, statt sie doppelt zu speichern. */
export function AlertForm({ draft, set, onClose, security: s, stock, quote, extras, own }: Props) {
  const [tried, setTried] = useState(false), push = usePush(), ref = useRef<HTMLFormElement>(null)
  const { kind, edit } = draft, cur = stock.currency, n = parseNumber(draft.text), value = draftValue(draft), self = kind === 'below' || kind === 'above', down = direction(kind) === 'down'
  const before = kind === 'buy' ? s?.buy_target : kind === 'sell' ? s?.sell_target : null, moves = !self && !!before && !!value && Number(before) !== Number(value)
  const twin = value && self ? own.find(a => a.id !== edit?.id && sameAlert(a, kind, value)) : undefined
  const price = quote && quote.currency === cur ? quote : null
  const now = price && value && !price.stale && draft.on ? (down ? price.price <= Number(value) : price.price >= Number(value)) : false
  useEffect(() => {
    // Am Smartphone passt nicht beides ganz ins Bild: dann beginnt es beim Chart
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' as const : 'smooth' as const, plot = innerWidth < 700 ? document.querySelector('.plot.pickable') : null
    if (plot) plot.scrollIntoView({ block: 'start', behavior }); else ref.current?.scrollIntoView({ block: 'nearest', behavior })
  }, [])
  const pick = (k: AlertKind) => {
    // Kauf- und Verkaufsalarm gibt es je Aktie einmal: statt eines zweiten den vorhandenen ändern
    const there = !edit && (k === 'buy' || k === 'sell') ? own.find(a => a.kind === k) : undefined, old = s && (k === 'buy' ? s.buy_target : k === 'sell' ? s.sell_target : null)
    set({ ...draft, kind: k, ...(there ? { edit: there } : {}), ...(!draft.text.trim() && old ? { text: toInput(old) } : {}) })
  }
  const save = useSave<void>(async store => {
    let sid = s?.id
    if (!sid) {
      // Nur für den Alarm angelegt: erscheint weder im Depot noch auf der Watchlist.
      await store.addSecurity({ symbol: stock.symbol, name: stock.name, currency: cur, exchange: stock.exchange, watched: false })
      sid = (await store.load()).securities.find(x => x.symbol === stock.symbol)?.id
      if (!sid) throw new AppError('Die Aktie konnte nicht angelegt werden.')
    }
    const more = extras.alertExtras ? { channel: draft.channel || null } : {}, was = edit ? { enabled: edit.enabled, paused: !!edit.paused } : { enabled: true, paused: false }
    // Nicht aktiv: ein schon ruhender Alarm bleibt, wie er ist; sonst pausieren, auf einer älteren Datenbank ausschalten
    const state = draft.on ? { enabled: true, ...(extras.alertExtras ? { paused: false } : {}) } : !was.enabled || was.paused ? {} : extras.alertExtras ? { paused: true } : { enabled: false }
    if (!self && value !== before) await store.updateSecurity(sid, kind === 'buy' ? { buy_target: value } : { sell_target: value })
    if (!edit) return store.addAlert({ security_id: sid, kind, price: self ? value : null, ...more, ...state })
    // Gleiche Grenze: ein ausgelöster Alarm bleibt ausgelöst, sonst käme sofort die nächste Nachricht
    const same = edit.kind === kind && (self ? sameAlert(edit, kind, value!) : Number(before) === Number(value))
    await store.updateAlert(edit.id, { ...more, ...state, ...(same ? {} : { kind, price: self ? value : null, triggered_at: null, waiting: false, mail_state: null, mail_error: null, mail_tries: 0 }) })
  }, edit ? 'Alarm geändert' : draft.on ? 'Alarm angelegt' : 'Alarm gespeichert, aber nicht aktiv')
  const way = draft.channel || extras.alertChannel || 'mail', devices = push.data?.server?.devices.length
  const missing = [way !== 'mail' && devices === 0 && 'Push ist noch auf keinem Gerät eingeschaltet.', (way !== 'push' || devices === 0) && !extras.alertEmail && 'Es ist keine E-Mail-Adresse hinterlegt.'].filter(Boolean).join(' ')
  return <form ref={ref} noValidate className="alert-form" aria-label={edit ? 'Kursalarm bearbeiten' : 'Neuer Kursalarm'} onSubmit={e => { e.preventDefault(); setTried(true); if (value && cur && !twin && !save.isPending) save.mutate(undefined, { onSuccess: () => onClose(true) }) }}>
    <div className="bar-head"><h3>{edit ? 'Kursalarm bearbeiten' : 'Neuer Kursalarm'}</h3><button type="button" className="icon" aria-label="Formular schließen" onClick={() => onClose()}><Icon name="x" /></button></div>
    <div className="cols">
      <Field label="Auslöser">{p => <select {...p} value={kind} onChange={e => pick(e.target.value as AlertKind)}>{(Object.keys(ALERT_KINDS) as AlertKind[]).map(k => <option key={k} value={k}>{ALERT_KINDS[k]}</option>)}</select>}</Field>
      <Field label={`Kursgrenze in ${cur}`} error={twin ? 'Diesen Alarm gibt es schon.' : tried && !value ? ('error' in n ? n.error : 'Der Wert muss größer als 0 sein.') : undefined} hint="Eintippen oder im Chart anklicken">{p => <input {...p} inputMode="decimal" autoComplete="off" value={draft.text} onChange={e => set({ ...draft, text: e.target.value })} />}</Field>
      {extras.alertExtras && <Field label="Benachrichtigung">{p => <select {...p} value={draft.channel} onChange={e => set({ ...draft, channel: e.target.value as AlertChannel | '' })}><option value="">Wie eingestellt ({CHANNELS[extras.alertChannel ?? 'mail']})</option>{(Object.keys(CHANNELS) as AlertChannel[]).map(c => <option key={c} value={c}>{CHANNELS[c]}</option>)}</select>}</Field>}
    </div>
    <label className="check"><input type="checkbox" checked={draft.on} onChange={e => set({ ...draft, on: e.target.checked })} /> Alarm ist aktiv</label>
    {value && <p className={`rule ${down ? 'down' : 'up'}`}><span aria-hidden="true">{down ? '▼' : '▲'}</span> Meldet sich, sobald der Kurs auf <b>{money(value, cur)}</b> oder {down ? 'darunter fällt' : 'darüber steigt'}.{price && <span className="quiet"> Aktuell {money(price.price, cur)}, Abstand {pctSigned((Number(value) / price.price - 1) * 100)}.</span>}</p>}
    {moves && <p className="notice">{kind === 'buy' ? 'Dein Kauflimit' : 'Dein Verkaufsziel'} an dieser Aktie ändert sich von {money(before, cur)} auf {money(value, cur)}.</p>}
    {!self && !before && value && <p className="hint">Wird zugleich als {kind === 'buy' ? 'Kauflimit' : 'Verkaufsziel'} an der Aktie gespeichert.</p>}
    {now && <p className="notice">Der aktuelle Kurs hat diese Grenze schon erreicht. Der Alarm löst bei der nächsten Prüfung aus.</p>}
    {missing && <p className="notice">{missing} <a href="#/watchlist/alarme">Einrichten</a></p>}
    <p className="hint">StockWatch schickt nur eine Nachricht und kauft oder verkauft nichts.</p>
    <p className="actions"><button className="primary" disabled={save.isPending || !cur}>Alarm speichern</button><button type="button" onClick={() => onClose()}>Abbrechen</button></p></form>
}
